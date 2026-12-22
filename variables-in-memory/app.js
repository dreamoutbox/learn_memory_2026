const BASE = 0x7ffee214; // fake stack address, purely illustrative
const program = [
  { code: "int x = 5;",      comment: "" },
  { code: "int y = 10;",     comment: "" },
  { code: "int *p = &x;",    comment: "" },
  { code: "y = x + y;",      comment: "// reads x and y, writes y" },
  { code: "// Where this fits in memory", comment: "", isNote:true },
];

// Each slot: name, type, size, addr offset, value bytes (little-endian, 4 bytes), isPointer, pointsTo(index)
let slots = [];
let step = -1; // -1 = before anything

function toLEBytes(num, size){
  const bytes = [];
  for(let i=0;i<size;i++){ bytes.push(num & 0xff); num = num >>> 8; }
  return bytes;
}
function hex(n,pad){ return "0x"+n.toString(16).padStart(pad||2,"0"); }

function addrForSlot(i){
  // slots laid out downward in address space (how we display it)
  return BASE - i*4;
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
  document.getElementById("emptyNote").style.display = slots.length ? "none":"block";

  // natural declaration order: first-declared stays on top (higher address),
  // each new local lands lower on the page — mirrors the stack growing DOWN
  slots.forEach((s, realIdx) => {
    const div = document.createElement("div");
    div.className = "slot in" + (s.justUpdated ? " flash":"");
    const bytesHtml = s.bytes.map(b => `<span class="byte ${s.hasValue? "set":""}">${hex(b)}</span>`).join("");
    let ptrLine = "";
    if(s.isPointer){
      const target = slots[s.pointsTo];
      ptrLine = `<div class="ptr-arrow">→ points to ${hex(addrForSlot(s.pointsTo),8)} (${target ? target.name : "?"})</div>`;
    }
    div.innerHTML = `
      <div class="addr">${hex(addrForSlot(realIdx),8)}</div>
      <div class="meta">
        <div class="top"><span class="vname">${s.name}</span><span class="vtype">${s.type}, ${s.size}B</span></div>
        <div class="bytes">${bytesHtml}</div>
        ${ptrLine}
      </div>`;
    stackEl.appendChild(div);
  });

  const curIsNote = step>=0 && program[step].isNote;
  document.getElementById("stackPanel").style.display = curIsNote ? "none" : "block";
  document.getElementById("notePanel").classList.toggle("show", curIsNote);
  if(curIsNote){ document.getElementById("noteContent").innerHTML = noteHtml; }

  document.getElementById("explain").textContent = step>=0
    ? (curIsNote ? "Zooming out: where the stack and heap sit in the full address space." : explanations[step])
    : "Press \"Next\" to run the first line.";
  document.getElementById("progress").textContent = step>=0 ? `Step ${step+1} / ${program.length}` : `Ready`;
  document.getElementById("prevBtn").disabled = step<0;
  document.getElementById("nextBtn").disabled = step>=program.length-1;
}

function escapeHtml(s){ return s.replace(/&/g,"&amp;").replace(/</g,"&lt;"); }

const explanations = [
  "int x = 5; — the compiler reserves 4 bytes on the stack at a fresh address. The value 5 is written into those bytes in little-endian order (least significant byte first).",
  "int y = 10; — another 4 bytes, right next to x in this example. x and y are independent boxes of memory; nothing links them.",
  "int *p = &x; — p is its own 4/8-byte box too, but instead of holding a number like 5, it holds the ADDRESS of x. The & operator means \"give me the address of\".",
  "y = x + y; — the CPU reads the bytes at x's address and y's address, adds them, and writes the result back into y's bytes. No new memory is created — existing boxes are just read and overwritten.",
  "",
];

const noteHtml = `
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
<p>x, y and p in this demo all live on the <strong>stack</strong> — the region near the top of the address space. That's why the panel above puts the first-declared variable at the top (higher address) and lands each new local below it (lower address): it mirrors the stack growing downward as the program pushes more locals.</p>
<p>The <strong>heap</strong> (malloc'd memory) sits lower in the address space and grows the opposite way — upward, toward the stack — as you allocate more. There's no heap in this particular program; see the <a href="../heap-memory/">heap-memory demo</a> for that side of the picture.</p>
<p>This layout (stack high, heap low, static data and code at the very bottom) is a convention of the OS/ABI, not something the C standard mandates — and real addresses are randomized per run (ASLR), so never rely on exact values.</p>
`;

function buildStateForStep(n){
  slots = [];
  const push = (name,type,size,value,isPointer,pointsTo)=>{
    slots.push({ name, type, size, bytes: toLEBytes(value,size), hasValue:true, isPointer, pointsTo, justUpdated:false });
  };
  if(n>=0) push("x","int",4,5,false,null);
  if(n>=1) push("y","int",4,10,false,null);
  if(n>=2) push("p","int*",4, addrForSlot(0), true, 0); // value = address of x (slot index 0)
  if(n>=3){
    const xv = 5, yv = 10;
    slots[1].bytes = toLEBytes(xv+yv,4);
    slots[1].justUpdated = true;
  }
}

document.getElementById("nextBtn").onclick = ()=>{
  if(step < program.length-1){ step++; buildStateForStep(step); render(); }
};
document.getElementById("prevBtn").onclick = ()=>{
  if(step > -1){ step--; buildStateForStep(step); render(); }
};
document.getElementById("resetBtn").onclick = ()=>{
  step = -1; buildStateForStep(step); render();
};

buildStateForStep(step);
render();
