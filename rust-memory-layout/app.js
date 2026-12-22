const T = {
  scalar: {
    name: "Scalars: int / float / bool / char / ()", size: "1–16 bytes, no pointer, no heap",
    stack: [["value","i8..i128, f32/f64, bool, char","ptr"]],
    heap: {label:"stack-resident only", bytes:[]},
    note: 'i8/u8/bool = 1B, i16/u16 = 2B, i32/u32/f32/char = 4B, i64/u64/f64 = 8B, i128/u128 = 16B, isize/usize = pointer-width (8B on 64-bit, varies by target). <code>()</code> the unit type is 0 bytes.'
  },
  tuple: {
    name: "(T1, T2, ...)", size: "sum of fields + alignment padding",
    stack: [["field 0","T1","ptr"],["field 1","T2","len"]],
    heap: {label:"no heap — compiler may reorder fields to minimize padding", bytes:[]},
    note: '<code>repr(Rust)</code> (the default) lets the compiler reorder fields for minimal padding — never assume declaration order matches memory order. Pin it with <code>#[repr(C)]</code> for FFI.'
  },
  array: {
    name: "[T; N]", size: "size_of::&lt;T&gt;() * N, contiguous",
    stack: [["elem 0","T","ptr"],["elem 1","T","ptr"],["...","T","ptr"],["elem N-1","T","ptr"]],
    heap: {label:"entirely inline — no allocation, no len/cap metadata", bytes:[]},
    note: 'Unlike <code>Vec</code>, the length is part of the type and known at compile time. Large arrays passed by value get fully copied on move unless accessed by reference — watch stack usage for big <code>N</code>.'
  },
  string: {
    name: "String", size: "24 bytes stack + heap buffer",
    stack: [["ptr","*mut u8","ptr"],["len","usize","len"],["cap","usize","cap"]],
    heap: {label:"heap (cap bytes allocated, len initialized)", bytes:["H","i","!",null,null,null]},
    note: 'Growable, owned, UTF-8 guaranteed. Mutating ops like <code>push_str</code> may reallocate if <code>len</code> would exceed <code>cap</code> — existing pointers/slices into it are invalidated.'
  },
  slice: {
    name: "&str / &[T]", size: "16 bytes (fat pointer, no ownership)",
    stack: [["ptr","*const u8","ptr"],["len","usize","len"]],
    heap: {label:"borrowed bytes (owned elsewhere)", bytes:["H","i","!",null]},
    note: 'A view, not an owner. No <code>cap</code> — a slice can never grow. <code>&dyn Trait</code> uses this exact same shape, but the second word is a vtable pointer instead of a length.'
  },
  vec: {
    name: "Vec&lt;T&gt;", size: "24 bytes stack + heap buffer (same shape as String)",
    stack: [["ptr","*mut T","ptr"],["len","usize","len"],["cap","usize","cap"]],
    heap: {label:"heap: [T, T, T, ...] (cap slots, len populated)", bytes:["T","T","T",null,null,null]},
    note: "<code>String</code> is literally a <code>Vec&lt;u8&gt;</code> with the UTF-8 invariant bolted on. <code>cap</code> grows geometrically (usually &times;2) on push."
  },
  vecdeque: {
    name: "VecDeque&lt;T&gt;", size: "24 bytes stack + heap ring buffer",
    stack: [["buf ptr","*mut T","ptr"],["head","usize","len"],["len","usize","cap"]],
    heap: {label:"heap: ring buffer — logical order wraps via (head + i) % cap", bytes:["T","T",null,"T"]},
    note: 'Same backing-allocation style as <code>Vec</code>, but logically circular: <code>push_front</code>/<code>push_back</code> are both O(1) amortized, unlike <code>Vec::insert(0, ..)</code> which shifts every element.'
  },
  binaryheap: {
    name: "BinaryHeap&lt;T&gt;", size: "same 3-word shape as Vec",
    stack: [["ptr","*mut T","ptr"],["len","usize","len"],["cap","usize","cap"]],
    heap: {label:"heap: Vec storage, implicitly arranged as a binary max-heap", bytes:["T","T","T",null]},
    note: 'A <code>Vec</code> under the hood with heap-order invariants enforced on push/pop (<code>sift_up</code>/<code>sift_down</code>). O(1) peek at the max, O(log n) push/pop. Wrap elements in <code>Reverse&lt;T&gt;</code> for a min-heap.'
  },
  hashmap: {
    name: "HashMap&lt;K, V&gt;", size: "~24–40 bytes stack metadata + heap table",
    stack: [["ctrl/table ptr","*mut u8","ptr"],["len","usize","len"],["bucket_mask","usize","cap"]],
    heap: {label:"heap: SIMD-scanned control bytes + (K,V) bucket array (SwissTable)", bytes:[]},
    note: 'No fixed small layout to memorize — std\'s map uses the <code>hashbrown</code> SwissTable design: a control-byte array scanned with SIMD for fast probing, plus a parallel bucket array. Iteration order is unspecified and randomized per-process (<code>RandomState</code>) to resist HashDoS.'
  },
  hashset: {
    name: "HashSet&lt;T&gt;", size: "identical layout to HashMap&lt;T, ()&gt;",
    stack: [["table ptr","*mut u8","ptr"],["len","usize","len"],["bucket_mask","usize","cap"]],
    heap: {label:"heap: identical SwissTable structure, value type zero-sized", bytes:[]},
    note: '<code>HashSet&lt;T&gt;</code> is a thin wrapper around <code>HashMap&lt;T, ()&gt;</code>, so it pays the same per-entry overhead as a map with a zero-sized value.'
  },
  btreemap: {
    name: "BTreeMap&lt;K, V&gt; / BTreeSet&lt;T&gt;", size: "tree of fixed-capacity nodes, not a simple struct",
    stack: [["root ptr","*mut Node","ptr"],["len","usize","len"]],
    heap: {label:"heap: B-tree nodes (B=6 in std), each holding several keys inline", bytes:[]},
    note: 'Keeps keys sorted, unlike <code>HashMap</code>. Each node batches multiple keys per cache line, so lookups beat a naive binary tree despite being O(log n) like one. Reach for it when you need ordered iteration or range queries (<code>.range(a..b)</code>).'
  },
  box: {
    name: "Box&lt;T&gt;", size: "8 bytes stack (thin pointer) for sized T",
    stack: [["ptr","*mut T","ptr"]],
    heap: {label:"heap: T (single value, exclusive owner)", bytes:["T"]},
    note: 'Just one pointer — no len/cap, because it owns exactly one <code>T</code>. <code>Box&lt;dyn Trait&gt;</code> becomes a 16-byte fat pointer (data ptr + vtable ptr) since the size isn\'t known at compile time.'
  },
  rc: {
    name: "Rc&lt;T&gt; / Arc&lt;T&gt;", size: "8 bytes stack, shared heap control block",
    stack: [["ptr","*mut RcBox<T>","ptr"]],
    heap: {label:"heap: [ strong: usize | weak: usize | value: T ]", bytes:["s","w","T",null]},
    note: '<code>Arc</code> uses atomic counters (thread-safe, slower increments); <code>Rc</code> uses plain <code>usize</code> (single-threaded only). Cloning bumps <code>strong</code>, never copies <code>T</code>.'
  },
  weak: {
    name: "Weak&lt;T&gt;", size: "8 bytes — same pointer shape as Rc/Arc",
    stack: [["ptr","*mut RcBox<T>","ptr"]],
    heap: {label:"points at the same control block, but only holds a weak count", bytes:["s","w","T",null]},
    note: 'Doesn\'t keep <code>T</code> alive or increment <code>strong</code>. Call <code>.upgrade()</code> to get <code>Option&lt;Rc&lt;T&gt;&gt;</code> before use — returns <code>None</code> once all strong refs are gone. The standard fix for parent↔child <code>Rc</code> cycles: child holds <code>Weak&lt;Parent&gt;</code>.'
  },
  cell: {
    name: "Cell&lt;T&gt;", size: "size_of::&lt;T&gt;() exactly — zero overhead",
    stack: [["value","T","ptr"]],
    heap: {label:"no heap, no extra bookkeeping", bytes:[]},
    note: 'Interior mutability via <code>get</code>/<code>set</code>/<code>replace</code> (<code>get</code> requires <code>T: Copy</code>). No runtime checks, no borrow flag — just a <code>T</code> mutable through a shared reference. Not <code>Sync</code>, so single-threaded only.'
  },
  refcell: {
    name: "RefCell&lt;T&gt;", size: "size_of::&lt;T&gt;() + one borrow-flag word",
    stack: [["borrow flag","isize, encodes #borrows","tag"],["value","T","ptr"]],
    heap: {label:"no heap — flag and value both inline", bytes:[]},
    note: '<code>.borrow()</code>/<code>.borrow_mut()</code> check the flag at runtime and panic on violation (e.g. a second mutable borrow) instead of failing at compile time. Pair with <code>Rc&lt;RefCell&lt;T&gt;&gt;</code> for shared mutable graphs.'
  },
  mutex: {
    name: "Mutex&lt;T&gt; / RwLock&lt;T&gt;", size: "OS-dependent lock state + size_of::&lt;T&gt;()",
    stack: [["lock state","futex/pthread primitive","tag"],["value","T","ptr"]],
    heap: {label:"platform-dependent — on Linux, typically inline futex, no heap alloc", bytes:[]},
    note: '<code>Mutex</code> allows one writer; <code>RwLock</code> allows many readers OR one writer. Both poison on panic-while-held by default — a poisoned lock makes later <code>.lock()</code> calls return <code>Err</code>, so don\'t blindly <code>.unwrap()</code> in production.'
  },
  optptr: {
    name: "Option&lt;&T&gt; / Option&lt;Box&lt;T&gt;&gt;", size: "same size as the inner pointer — 0 overhead",
    stack: [["0x0 or ptr","niche-optimized","ptr"]],
    heap: {label:"no extra heap, no discriminant byte", bytes:["T"]},
    note: 'The "niche optimization": a reference or <code>Box</code> can never be null, so the compiler reuses the all-zero bit pattern as <code>None</code> instead of adding a tag. Verify with <code>size_of::&lt;Option&lt;&u8&gt;&gt;() == size_of::&lt;&u8&gt;()</code>.'
  },
  optint: {
    name: "Option&lt;i32&gt;", size: "8 bytes — tag + value, no spare bits to steal",
    stack: [["tag","Some/None","tag"],["value","i32","ptr"]],
    heap: {label:"no heap — entirely stack-resident", bytes:[]},
    note: 'Plain integers have no invalid bit pattern to hijack, so a real discriminant is needed. Wrapping hot-path integers in <code>Option</code> isn\'t free the way it is for pointers — reach for <code>NonZeroI32</code> if you want the niche trick back.<br><br><strong>Tag size isn\'t fixed.</strong> The compiler picks the smallest discriminant for the variant count, then folds it into whatever alignment padding the payload already leaves — or drops it to 0 bytes via niche optimization. No <code>repr(Rust)</code> guarantee across versions; measure, don\'t assume:<br><code>size_of::&lt;Option&lt;i32&gt;&gt;()</code> → 8 (tag rides in i32\'s padding)<br><code>size_of::&lt;Option&lt;u8&gt;&gt;()</code> → 2 (no spare padding, tag costs 1 byte)<br><code>size_of::&lt;Option&lt;&i32&gt;&gt;()</code> → 8 (niche: tag costs 0 bytes)'
  },
  result: {
    name: "Result&lt;T, E&gt;", size: "tag + max(size_of(T), size_of(E)) + padding",
    stack: [["tag","Ok/Err","tag"],["payload","max(T, E) size","ptr"]],
    heap: {label:"no heap by default — payload lives inline", bytes:[]},
    note: 'Like any enum, a large <code>Err</code> variant inflates every <code>Result</code>, even on the hot <code>Ok</code> path. Common fix: <code>Box</code> the error type, or use a slim enum plus <code>anyhow</code>/<code>thiserror</code> indirection to keep <code>Result&lt;T, E&gt;</code> small.<br><br><strong>Same tag rules as Option</strong> above: size steps up (u8/u16/...) with variant count but merges into alignment padding when possible.<br><code>size_of::&lt;Result&lt;i32,i32&gt;&gt;()</code> → 8<br><code>size_of::&lt;Result&lt;(),()&gt;&gt;()</code> → 1 (tag is the only data)'
  },
  enumv: {
    name: "enum E { A(T1), B(T2), C }", size: "tag + max(size_of(T1), size_of(T2)) + padding",
    stack: [["tag","u8/u16/u32","tag"],["payload","max variant size","ptr"]],
    heap: {label:"no heap by default — payload lives inline on the stack", bytes:[]},
    note: 'Every variant reserves space for the <em>largest</em> one — a rarely-used large variant bloats every instance. Box large/rare variants to shrink the common case. Default <code>#[repr(Rust)]</code> gives no cross-compile-version layout guarantee; pin <code>#[repr(C)]</code>/<code>#[repr(u8)]</code> across FFI.'
  },
  phantom: {
    name: "PhantomData&lt;T&gt;", size: "0 bytes — purely compile-time",
    stack: [["(nothing)","zero-sized","ptr"]],
    heap: {label:"doesn't exist at runtime at all", bytes:[]},
    note: 'Tells the compiler "act as if I own/borrow a <code>T</code>" for variance, drop-check, and <code>Send</code>/<code>Sync</code> auto-trait purposes, without storing anything. Common in unsafe code wrapping raw pointers that logically own a <code>T</code>.'
  },
};

const GROUPS = [
  {g:"Scalars & compound", keys:["scalar","tuple","array"]},
  {g:"Strings & slices", keys:["string","slice"]},
  {g:"Vec family", keys:["vec","vecdeque","binaryheap"]},
  {g:"Maps & sets", keys:["hashmap","hashset","btreemap"]},
  {g:"Smart pointers", keys:["box","rc","weak"]},
  {g:"Interior mutability", keys:["cell","refcell","mutex"]},
  {g:"Option / Result / enum", keys:["optptr","optint","result","enumv"]},
  {g:"Zero-sized", keys:["phantom"]},
];

const nav = document.getElementById("nav");
let navHtml = "<h1>Rust type layouts</h1>";
for (const {g, keys} of GROUPS) {
  navHtml += `<div class="group-label">${g}</div>`;
  navHtml += keys.map(k => `<button data-k="${k}" class="mono">${T[k].name}</button>`).join("");
}
nav.innerHTML = navHtml;

function render(k){
  const t = T[k];
  [...nav.querySelectorAll("button")].forEach(b => b.classList.toggle("active", b.dataset.k === k));
  const words = t.stack.map(([f,ty,cls]) =>
    `<div class="word ${cls}"><span class="f">${f}</span><span class="t">${ty}</span></div>`
  ).join("");
  const bytes = t.heap.bytes.map(b =>
    `<div class="byte${b!==null ? ' filled':''}">${b!==null ? b : ''}</div>`
  ).join("");
  const heapBlock = t.heap.bytes.length
    ? `<div class="arrow">↓ points to</div>
       <div class="heap"><div class="lbl">${t.heap.label}</div><div class="bytes">${bytes}</div></div>`
    : `<div class="arrow" style="opacity:.5">(${t.heap.label})</div>`;

  document.getElementById("view").innerHTML = `
    <div class="title">${t.name}</div>
    <div class="size">${t.size}</div>
    <div class="stack-row">${words}</div>
    ${heapBlock}
    <div class="note">${t.note}</div>
  `;
}

nav.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (b) render(b.dataset.k);
});

render("scalar");
