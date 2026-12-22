const STACK_BASE = 0x7ffee214;
const HEAP_BASE   = 0x55a1b000;

const program = [
  { code: "int *p = malloc(sizeof(int));", comment: "// ask the heap for 4 bytes" },
  { code: "*p = 42;",                      comment: "// write through the pointer" },
  { code: "int *q = malloc(sizeof(int));", comment: "// a second, independent block" },
  { code: "*q = 7;",                       comment: "" },
  { code: "free(p);",                      comment: "// release p's block back to the allocator" },
  { code: "// p is now a dangling pointer", comment: "" },
  { code: "p = NULL;", comment: "// defensive fix: null it right after free" },
  { code: "// Q&A: malloc(4) vs malloc(sizeof(int))", comment: "", page:"qa" },
  { code: "// Where stack & heap sit in memory", comment: "", page:"layout" },
];

const explanations = [
  "malloc(sizeof(int)) asks the heap allocator for 4 bytes and hands back the address of that block. p itself lives on the STACK — it's just a 4/8-byte box holding that heap address. The block's contents are uninitialized garbage until you write to it.",
  "*p = 42; dereferences p: \"go to the address stored in p, and write 42 there.\" The write lands on the HEAP, not inside p itself.",
  "A second malloc() call returns a different address. Heap blocks are independent — freeing one never affects the other.",
  "*q = 7; same idea: follow q's address, write the value there.",
  "free(p) tells the allocator \"I'm done with this block, it can be reused.\" The bytes may still physically contain 42 for a moment, but the allocator is now free to hand that address to someone else.",
  "p still holds the old address — that's a DANGLING POINTER. Reading or writing through it now is undefined behavior: a classic use-after-free bug. Setting p = NULL; after free is the standard defensive habit.",
  "p = NULL; makes the danger visible. NULL isn't a valid address, so *p after this line crashes immediately and loudly (a segfault) instead of silently reading or corrupting memory that malloc() may have already handed to someone else. Always pair every free(ptr) with ptr = NULL;.",
  "",
  "",
];

const qaHtml = `
  <p><span class="tag bad">Fragile</span> <code>malloc(4)</code> assumes <code>int</code> is exactly 4 bytes everywhere. That's true on almost all modern desktop/server targets (32-bit and 64-bit mainstream platforms), but the C standard only guarantees <code>int</code> is <em>at least</em> 16 bits — some embedded/historical/DSP targets really do use a different size.</p>
  <p><span class="tag">Portable</span> <code>sizeof(int)</code> is computed by the compiler for whatever the target architecture actually is. It's always correct, with zero runtime cost — the value is baked in at compile time.</p>
  <pre>/* fragile: breaks silently if int isn't 4 bytes on some target */
int *p = malloc(4);

/* portable: compiler fills in the right size for this build */
int *p = malloc(sizeof(int));

/* best practice: size comes from what p points to, not its type name */
int *p = malloc(sizeof(*p));
/* if you later change "int *p" to "long *p", this line needs no edit — */
/* one less place for a copy-paste bug to hide.                        */</pre>
  <p>Rule of thumb: never hardcode a byte count for a built-in type. Use <code>sizeof(type)</code>, or better, <code>sizeof(*ptr)</code> / <code>sizeof(varname)</code> so the size always tracks the actual declaration.</p>
`;
const layoutHtml = `
<pre>high addresses  ┌─────────────┐
                │    stack    │  ← grows DOWN (toward lower addresses)
                │      ↓      │     as you call deeper / push more locals
                ├─────────────┤
                │  (free gap) │
                ├─────────────┤
                │      ↑      │
                │    heap     │  ← grows UP (toward higher addresses)
                │             │     as you malloc more
                ├─────────────┤
                │     BSS     │
                │    data     │
                │    text     │
low addresses   └─────────────┘</pre>
<p>That's why the memory column above puts the highest address at the top. The stack section shows p and q near the high end of the address space, with each new local landing further down — the stack growing DOWN. The heap section shows the malloc'd blocks with the most recently allocated block nearest the top of that section, closest to the stack — the heap growing UP toward higher addresses as you allocate more.</p>
<p>Below both, at the lowest addresses, sit the segments that exist before <code>main()</code> even runs: <strong>BSS</strong> (zero-initialized globals/statics), <strong>DATA</strong> (initialized globals/statics), and <strong>TEXT</strong> (the compiled instructions themselves). Unlike the stack and heap, these don't grow or shrink while the program runs — their size is fixed at compile/link time.</p>
<p>This is the conventional process layout on mainstream OS/CPU combinations (Linux/macOS/Windows on x86-64 or ARM) — an ABI/OS convention, not something the C standard requires. ASLR randomizes the real base addresses at every run, and large allocations may come from <code>mmap</code> instead of the traditional heap, so never rely on exact addresses in real code.</p>
`;
let step = -1;
let stackSlots = [];
let heapSlots = []; // {addr, size, bytes, hasValue, freed}

function toLEBytes(num,size){ const b=[]; for(let i=0;i<size;i++){ b.push(num & 0xff); num=num>>>8; } return b; }
function hex(n,pad){ return "0x"+n.toString(16).padStart(pad||2,"0"); }
function escapeHtml(s){ return s.replace(/&/g,"&amp;").replace(/</g,"&lt;"); }

function heapAddr(i){ return HEAP_BASE + i*16; } // space blocks out for readability

function buildStateForStep(n){
  stackSlots = [];
  heapSlots = [];
  const pushStack = (name,target,freed)=>{
    stackSlots.push({ name, type:"int*", size:4, bytes: toLEBytes(target,4), isPointer:true, target, freed });
  };
  const pushHeap = (value,justUpdated)=>{
    heapSlots.push({ addr: heapAddr(heapSlots.length), size:4, bytes: toLEBytes(value||0,4), hasValue: value!==undefined, freed:false, justUpdated });
  };

  if(n>=0){ pushHeap(undefined,false); pushStack("p", heapSlots[0].addr, false); }
  if(n>=1){ heapSlots[0].bytes = toLEBytes(42,4); heapSlots[0].hasValue = true; heapSlots[0].justUpdated = true; }
  if(n>=2){ pushHeap(undefined,false); pushStack("q", heapSlots[1].addr, false); }
  if(n>=3){ heapSlots[1].bytes = toLEBytes(7,4); heapSlots[1].hasValue = true; heapSlots[1].justUpdated = true; }
  if(n>=4){ heapSlots[0].freed = true; }
  if(n>=5){ stackSlots[0].freed = true; } // p is now dangling
  if(n>=6){ stackSlots[0].bytes = toLEBytes(0,4); stackSlots[0].target = 0; stackSlots[0].freed = false; stackSlots[0].isNull = true; }
}

function render(){
  const codeEl = document.getElementById("code");
  codeEl.innerHTML = program.map((l,i)=>{
    const active = i===step ? "active":"";
    const cmt = l.comment ? ` <span class="cmt">${l.comment}</span>`:"";
    return `<span class="line ${active}">${escapeHtml(l.code)}${cmt}</span>`;
  }).join("\n");

  const stackEl = document.getElementById("stack");
  stackEl.innerHTML = "";
  document.getElementById("stackEmpty").style.display = stackSlots.length ? "none":"block";
  // natural declaration order: first-declared pointer stays on top (higher address);
  // each new local lands lower — mirrors the stack growing DOWN
  stackSlots.forEach((s, realIdx)=>{
    const div = document.createElement("div");
    div.className = "slot in";
    const bytesHtml = s.bytes.map(b=>`<span class="byte set">${hex(b)}</span>`).join("");
    const arrowClass = (s.freed || s.isNull) ? "ptr-arrow dangling" : "ptr-arrow";
    const arrowText = s.isNull
      ? `→ NULL — safe, no address to misuse`
      : s.freed
        ? `✕ points to ${hex(s.target,8)} — FREED (dangling!)`
        : `→ points to ${hex(s.target,8)} on the heap`;
    div.innerHTML = `
      <div class="addr">${hex(STACK_BASE - realIdx*4,8)}</div>
      <div class="meta">
        <div class="top"><span class="vname">${s.name}</span><span class="vtype">${s.type}, ${s.size}B</span></div>
        <div class="bytes">${bytesHtml}</div>
        <div class="${arrowClass}">${arrowText}</div>
      </div>`;
    stackEl.appendChild(div);
  });

  const heapEl = document.getElementById("heap");
  heapEl.innerHTML = "";
  document.getElementById("heapEmpty").style.display = heapSlots.length ? "none":"block";
  // newest block (highest address) nearest the top of this section: mirrors the heap growing UP toward the stack
  [...heapSlots].reverse().forEach((s)=>{
    const originalIdx = heapSlots.indexOf(s);
    const div = document.createElement("div");
    div.className = "slot in" + (s.justUpdated ? " flash":"") + (s.freed ? " freed":"");
    const bytesHtml = s.bytes.map(b=>`<span class="byte ${s.hasValue?"set":""}">${hex(b)}</span>`).join("");
    div.innerHTML = `
      <div class="addr">${hex(s.addr,8)}</div>
      <div class="meta">
        <div class="top"><span class="vname">${s.freed ? "(freed block)" : "heap block " + (originalIdx+1)}</span><span class="vtype">int, 4B</span></div>
        <div class="bytes">${bytesHtml}</div>
      </div>`;
    heapEl.appendChild(div);
  });

  const curPage = step>=0 ? program[step].page : null;
  const curIsSide = curPage === "qa" || curPage === "layout";
  document.getElementById("memoryPanel").style.display = curIsSide ? "none" : "block";
  document.getElementById("qaPanel").classList.toggle("show", curIsSide);
  if(curPage === "qa"){
    document.getElementById("qaPanelTitle").textContent = "Q&A";
    document.getElementById("qaContent").innerHTML = qaHtml;
  } else if(curPage === "layout"){
    document.getElementById("qaPanelTitle").textContent = "Where stack & heap sit in memory";
    document.getElementById("qaContent").innerHTML = layoutHtml;
  }

  document.getElementById("explain").textContent = step>=0
    ? (curPage === "qa" ? "A common follow-up question about sizing allocations correctly."
       : curPage === "layout" ? "Zooming out: how this maps onto the full process address space."
       : explanations[step])
    : "Press \"Next\" to run the first line.";
  document.getElementById("progress").textContent = step>=0 ? `Step ${step+1} / ${program.length}` : "Ready";
  document.getElementById("prevBtn").disabled = step<0;
  document.getElementById("nextBtn").disabled = step>=program.length-1;
}

document.getElementById("nextBtn").onclick = ()=>{ if(step<program.length-1){ step++; buildStateForStep(step); render(); } };
document.getElementById("prevBtn").onclick = ()=>{ if(step>-1){ step--; buildStateForStep(step); render(); } };
document.getElementById("resetBtn").onclick = ()=>{ step=-1; buildStateForStep(step); render(); };

buildStateForStep(step);
render();
