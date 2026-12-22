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
  cow: {
    name: "Cow&lt;'a, B&gt;", size: "24 bytes for str/[u8] (same as String/Vec)",
    stack: [["ptr","*const/mut u8","ptr"],["len","usize","len"],["cap or tag","usize / niche","tag"]],
    heap: {label:"Borrowed points at existing data; Owned allocates on heap (shown: Owned)", bytes:["H","i","!",null,null,null]},
    note: 'Clone-on-write enum: <code>Borrowed(&amp;\'a B)</code> or <code>Owned(B::Owned)</code>. On 64-bit, <code>Cow&lt;\'_, str&gt;</code> and <code>Cow&lt;\'_, [u8]&gt;</code> are both 24B (same size as <code>String</code>/<code>Vec</code>) — no extra word for the discriminant; <code>Option&lt;Cow&lt;\'_, str&gt;&gt;</code> is also 24B. Calling <code>to_mut()</code> clones into <code>Owned</code> only if it was <code>Borrowed</code>. For sized types like <code>Cow&lt;\'_, i32&gt;</code>, size is 16B.'
  },
  cstr: {
    name: "CString / &amp;CStr", size: "16 bytes stack (no cap field)",
    stack: [["ptr","*const/mut c_char","ptr"],["len","usize (incl. \\0)","len"]],
    heap: {label:"heap (CString) or borrowed bytes ending in NUL terminator", bytes:["H","i","\\0"]},
    note: 'Both <code>CString</code> and <code>&amp;CStr</code> are 16B fat pointers on 64-bit. <code>CString</code> wraps <code>Box&lt;[u8]&gt;</code> with a guaranteed trailing <code>\\0</code> and no interior NULs — no <code>cap</code> word because it is not meant to grow.'
  },
  ospath: {
    name: "OsString / PathBuf", size: "24 bytes owned, 16 bytes borrowed (&amp;OsStr / &amp;Path)",
    stack: [["ptr","*mut u8","ptr"],["len","usize","len"],["cap","usize","cap"]],
    heap: {label:"heap buffer in platform-native encoding (not guaranteed UTF-8)", bytes:["/","a","/","b",null,null]},
    note: '<code>OsString</code>/<code>PathBuf</code> share the 24B growable shape of <code>String</code>, and <code>&amp;OsStr</code>/<code>&amp;Path</code> share the 16B fat-pointer shape of <code>&amp;str</code>. They relax UTF-8 to accept arbitrary OS byte/wide-char sequences.'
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
    name: "HashMap&lt;K, V&gt;", size: "48 bytes stack (64-bit) + heap table",
    stack: [["hash_builder","RandomState (16B)","tag"],["ctrl ptr","NonNull&lt;u8&gt;","ptr"],["bucket_mask","usize","cap"],["growth_left","usize","cap"],["items","usize","len"]],
    heap: {label:"heap: SIMD-scanned control bytes + (K,V) bucket array (SwissTable)", bytes:[]},
    note: 'On 64-bit, <code>size_of::&lt;HashMap&lt;i32, i32&gt;&gt;()</code> is 48B: 16B for <code>RandomState</code> (two <code>u64</code> SipHash keys) plus 32B for <code>hashbrown</code>\'s <code>RawTable</code> header. The heap allocation holds a control-byte array scanned with SIMD for fast probing alongside the bucket array. Iteration order is unspecified and randomized per-process to resist HashDoS.'
  },
  linkedlist: {
    name: "LinkedList&lt;T&gt;", size: "24 bytes stack + one heap allocation per node",
    stack: [["head","Option&lt;NonNull&lt;Node&gt;&gt;","ptr"],["tail","Option&lt;NonNull&lt;Node&gt;&gt;","ptr"],["len","usize","len"]],
    heap: {label:"heap: separate node per element [ next | prev | element ]", bytes:["p","n","T","p","n","T"]},
    note: 'Doubly-linked list: O(1) split/append and push/pop at both ends, but every element triggers its own heap allocation and pointer chasing kills cache locality. In Rust, <code>Vec</code> or <code>VecDeque</code> is almost always faster.'
  },
  hashset: {
    name: "HashSet&lt;T&gt;", size: "identical layout to HashMap&lt;T, ()&gt;",
    stack: [["table ptr","*mut u8","ptr"],["len","usize","len"],["bucket_mask","usize","cap"]],
    heap: {label:"heap: identical SwissTable structure, value type zero-sized", bytes:[]},
    note: '<code>HashSet&lt;T&gt;</code> is a thin wrapper around <code>HashMap&lt;T, ()&gt;</code>, so it pays the same per-entry overhead as a map with a zero-sized value.'
  },
  btreemap: {
    name: "BTreeMap&lt;K, V&gt; / BTreeSet&lt;T&gt;", size: "24 bytes stack (64-bit) + heap B-tree nodes",
    stack: [["root ptr","Option&lt;Root&gt;","ptr"],["height","usize","cap"],["len","usize","len"]],
    heap: {label:"heap: B-tree nodes (B=6 in std), each holding several keys inline", bytes:[]},
    note: 'On 64-bit, <code>size_of::&lt;BTreeMap&lt;i32, i32&gt;&gt;()</code> is 24B (the root handle stores both the node pointer and tree height, plus <code>len</code>). Keeps keys sorted, unlike <code>HashMap</code>. Each node batches multiple keys per cache line, so lookups beat a naive binary tree despite being O(log n). Reach for it when you need ordered iteration or range queries (<code>.range(a..b)</code>).'
  },
  box: {
    name: "Box&lt;T&gt;", size: "8 bytes stack (thin pointer) for sized T",
    stack: [["ptr","*mut T","ptr"]],
    heap: {label:"heap: T (single value, exclusive owner)", bytes:["T"]},
    note: 'Just one pointer — no len/cap, because it owns exactly one <code>T</code>. <code>Box&lt;dyn Trait&gt;</code> becomes a 16-byte fat pointer (data ptr + vtable ptr) since the size isn\'t known at compile time.'
  },
  boxslice: {
    name: "Box&lt;[T]&gt; / Box&lt;str&gt;", size: "16 bytes stack (fat pointer, no cap)",
    stack: [["ptr","*mut T / u8","ptr"],["len","usize","len"]],
    heap: {label:"heap: exact-sized [T, T, ...] buffer", bytes:["T","T","T"]},
    note: 'Drops the <code>cap</code> word compared to <code>Vec&lt;T&gt;</code>/<code>String</code> (24B → 16B) when the length never needs to change. <code>Rc&lt;[T]&gt;</code>/<code>Arc&lt;str&gt;</code> are also 16B fat pointers pointing to a single shared control block + inline elements.'
  },
  dynptr: {
    name: "&amp;dyn Trait / Box&lt;dyn Trait&gt;", size: "16 bytes stack (fat pointer)",
    stack: [["data ptr","*const / *mut ()","ptr"],["vtable ptr","*const VTable","tag"]],
    heap: {label:"data ptr targets the concrete value; vtable ptr targets static drop/size/align/fn pointers", bytes:["T"]},
    note: 'Dynamic dispatch uses two words: one pointer to the concrete value (heap for <code>Box&lt;dyn Trait&gt;</code>, anywhere for <code>&amp;dyn Trait</code>) and one pointer to a compiler-generated read-only vtable holding <code>drop_in_place</code>, size, alignment, and trait method pointers.'
  },
  nonnull: {
    name: "NonNull&lt;T&gt; / *const / *mut", size: "8 bytes thin (16 bytes for DST)",
    stack: [["ptr","*mut T (non-zero for NonNull)","ptr"]],
    heap: {label:"points anywhere (no ownership or lifetime tracking)", bytes:["T"]},
    note: 'Raw pointers <code>*const T</code> and <code>*mut T</code> can be null, so <code>Option&lt;*mut T&gt;</code> grows to 16B. <code>NonNull&lt;T&gt;</code> promises non-null (and is covariant in <code>T</code>), restoring niche optimization: <code>Option&lt;NonNull&lt;T&gt;&gt;</code> is 8B.'
  },
  pin: {
    name: "Pin&lt;P&gt;", size: "exact same size as P (transparent wrapper)",
    stack: [["pointer","P (e.g. Box&lt;T&gt; = 8B)","ptr"]],
    heap: {label:"same target as P — no extra metadata", bytes:["T"]},
    note: '<code>#[repr(transparent)]</code> over the pointer <code>P</code> (<code>size_of::&lt;Pin&lt;Box&lt;i32&gt;&gt;&gt;()</code> is 8B). Enforces at compile time (and via <code>unsafe</code> contract) that the pointee will not be moved before being dropped — required for self-referential async futures.'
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
  unsafecell: {
    name: "UnsafeCell&lt;T&gt;", size: "size_of::&lt;T&gt;() exactly — zero overhead",
    stack: [["value","T","ptr"]],
    heap: {label:"no heap, no flag, no runtime check", bytes:[]},
    note: 'The single compiler-recognized primitive for interior mutability. <code>Cell</code>, <code>RefCell</code>, <code>Mutex</code>, <code>RwLock</code>, and <code>OnceCell</code> are all built on top of <code>UnsafeCell&lt;T&gt;</code> to opt out of LLVM\'s immutability assumptions for shared references.'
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
  oncecell: {
    name: "OnceCell&lt;T&gt; / OnceLock&lt;T&gt;", size: "8B for i32; niche-optimized in OnceCell",
    stack: [["state","init flag / atomic","tag"],["value","MaybeUninit&lt;T&gt;","ptr"]],
    heap: {label:"no heap — inline init state and value slot", bytes:[]},
    note: 'Write-once interior mutability: <code>OnceCell</code> is single-threaded, <code>OnceLock</code> is thread-safe. Both are 8B for <code>i32</code>. For types with a niche like <code>String</code>, <code>OnceCell&lt;String&gt;</code> is 24B (reuses <code>Option&lt;String&gt;</code>\'s niche), while <code>OnceLock&lt;String&gt;</code> is 32B (needs its own atomic state word).'
  },
  lazycell: {
    name: "LazyCell&lt;T&gt; / LazyLock&lt;T&gt;", size: "16B for i32 (value or initializer fn)",
    stack: [["state","init flag / atomic","tag"],["payload","T or init F","ptr"]],
    heap: {label:"no heap — stores initializer until first deref", bytes:[]},
    note: 'Wraps an initialization closure/fn alongside the value slot and runs it on first access. For <code>i32</code>, both are 16B. With <code>String</code> and <code>fn() -&gt; String</code>, <code>LazyCell</code> is 24B while <code>LazyLock</code> is 32B (due to its atomic state word).'
  },
  atomic: {
    name: "AtomicBool / AtomicUsize / AtomicPtr", size: "same size as the inner primitive (1B / 8B / 8B)",
    stack: [["value","atomic integer or ptr","ptr"]],
    heap: {label:"no heap, no OS lock word", bytes:[]},
    note: 'Wraps <code>UnsafeCell</code> with hardware atomic instructions and memory ordering (<code>Relaxed</code>, <code>Acquire</code>, <code>Release</code>, <code>SeqCst</code>). Same size as <code>bool</code>/<code>usize</code>/<code>*mut T</code> — far leaner than <code>Mutex&lt;T&gt;</code> when a single word is enough.'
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
    name: "Option&lt;i32&gt;", size: "8 bytes — 4B value + 1B tag + 3B tail padding",
    stack: [["tag","Some/None (1B)","tag"],["value","i32 (4B)","ptr"],["pad","3B tail padding","tag"]],
    heap: {label:"no heap — entirely stack-resident", bytes:[]},
    note: 'Plain integers have no invalid bit pattern to hijack, so a real discriminant is needed. Wrapping hot-path integers in <code>Option</code> isn\'t free the way it is for pointers — reach for <code>NonZeroI32</code> if you want the niche trick back.<br><br><strong>Tag size isn\'t fixed.</strong> The compiler picks the smallest discriminant for the variant count, then aligns the enum to its largest field alignment — or drops the tag to 0 bytes via niche optimization. No <code>repr(Rust)</code> guarantee across versions; measure, don\'t assume:<br><code>size_of::&lt;Option&lt;i32&gt;&gt;()</code> → 8 (4B i32 + 1B tag + 3B tail padding; i32 itself has no internal padding)<br><code>size_of::&lt;Option&lt;u8&gt;&gt;()</code> → 2 (1B u8 + 1B tag, align 1)<br><code>size_of::&lt;Option&lt;&amp;i32&gt;&gt;()</code> → 8 (niche: tag costs 0 bytes)'
  },
  nonzero: {
    name: "NonZero*", size: "same size as inner integer — unlocks Option niche",
    stack: [["value","u8..u128 / i8..i128 (≠ 0)","ptr"]],
    heap: {label:"no heap — 0 bit pattern reserved as niche", bytes:[]},
    note: 'Forbidding zero frees the all-zero bit pattern for <code>Option</code>: <code>size_of::&lt;Option&lt;NonZeroU32&gt;&gt;()</code> is 4B instead of 8B. Other niche-enabled primitives in <code>std</code>: <code>Option&lt;bool&gt;</code> is 1B (only 0 and 1 are valid) and <code>Option&lt;char&gt;</code> is 4B (values outside Unicode scalar range are invalid).'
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
  unionv: {
    name: "union U { a: T1, b: T2 }", size: "max(size_of(T1), size_of(T2)) + padding — no tag",
    stack: [["payload","overlapping fields, no discriminant","ptr"]],
    heap: {label:"no heap — all fields start at offset 0", bytes:[]},
    note: 'Unlike <code>enum</code>, a <code>union</code> stores no tag to track which field is active, so reading any field requires <code>unsafe</code>. Used mainly for C FFI and low-level internals like <code>MaybeUninit&lt;T&gt;</code>.'
  },
  fnptr: {
    name: "fn() / closure", size: "8 bytes for fn ptr; closure = sum of captures",
    stack: [["code ptr","fn(...) -&gt; R (8B)","ptr"]],
    heap: {label:"no heap — non-capturing closures are 0B; capturing closures store captured values inline", bytes:[]},
    note: 'A plain function pointer <code>fn()</code> is an 8B non-null code pointer (<code>Option&lt;fn()&gt;</code> is 8B via niche). Each closure compiles to a unique anonymous struct containing only the values/references it captures — 0B if it captures nothing, in which case it can coerce to <code>fn()</code>.'
  },
  waker: {
    name: "Waker", size: "16 bytes stack (manual fat pointer)",
    stack: [["data ptr","*const ()","ptr"],["vtable ptr","*const RawWakerVTable","tag"]],
    heap: {label:"executor-owned task state + static vtable (clone, wake, wake_by_ref, drop)", bytes:["T"]},
    note: 'A real-world <code>std</code> example of hand-rolled dynamic dispatch: the exact same 2-word shape as <code>&amp;dyn Trait</code>, implemented with a raw pointer and a struct of function pointers so async executors can choose how task state is allocated and ref-counted.'
  },
  maybeuninit: {
    name: "MaybeUninit&lt;T&gt;", size: "size_of::&lt;T&gt;() exactly — no init tag",
    stack: [["storage","union { uninit: (), value: T }","ptr"]],
    heap: {label:"no heap — caller tracks initialization manually", bytes:[]},
    note: 'A <code>union</code> wrapper that lets memory hold uninitialized bytes without UB and suppresses automatic <code>Drop</code>. Used to build <code>Vec</code> spare capacity, <code>OnceCell</code>, and fixed-size arrays filled incrementally.'
  },
  manuallydrop: {
    name: "ManuallyDrop&lt;T&gt;", size: "size_of::&lt;T&gt;() exactly — zero overhead",
    stack: [["value","T","ptr"]],
    heap: {label:"no heap — suppresses automatic Drop", bytes:[]},
    note: 'Same layout as <code>T</code> (<code>ManuallyDrop&lt;String&gt;</code> is 24B), but the compiler will not call <code>T</code>\'s destructor when it goes out of scope. Used when ownership is transferred manually (e.g., inside <code>union</code> fields or FFI).'
  },
  infallible: {
    name: "Infallible", size: "0 bytes — uninhabited (0-variant enum)",
    stack: [["(impossible)","zero variants","ptr"]],
    heap: {label:"can never be constructed at runtime", bytes:[]},
    note: 'An enum with zero variants cannot exist at runtime. Using it in <code>Result&lt;T, Infallible&gt;</code> eliminates the discriminant completely: <code>size_of::&lt;Result&lt;i32, Infallible&gt;&gt;()</code> is 4B, and <code>Result&lt;String, Infallible&gt;</code> is 24B.'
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
  {g:"Strings & slices", keys:["string","slice","cow","cstr","ospath"]},
  {g:"Vec family", keys:["vec","vecdeque","binaryheap"]},
  {g:"Maps, sets & lists", keys:["hashmap","hashset","btreemap","linkedlist"]},
  {g:"Smart pointers & DSTs", keys:["box","boxslice","dynptr","rc","weak","nonnull","pin"]},
  {g:"Interior mutability & atomics", keys:["unsafecell","cell","refcell","oncecell","lazycell","mutex","atomic"]},
  {g:"Option / Result / enum / union", keys:["optptr","optint","nonzero","result","enumv","unionv"]},
  {g:"Functions & async", keys:["fnptr","waker"]},
  {g:"Zero-sized & layout wrappers", keys:["phantom","infallible","maybeuninit","manuallydrop"]},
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
