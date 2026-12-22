// Data-driven ELF section explorer. Sections are listed in typical file order
// for a GCC/ld dynamically linked, PIE x86-64 Linux binary.

const Group = Object.freeze({
  META: "meta",
  LINK: "link",
  CODE: "code",
  RODATA: "rodata",
  DATA: "data",
  BSS: "bss",
  TLS: "tls",
  DEBUG: "debug",
  TABLE: "table",
  RUNTIME: "runtime",
});

const GROUP_INFO = {
  [Group.META]: { label: "Metadata / notes", color: "var(--purple)" },
  [Group.LINK]: { label: "Dynamic linking info", color: "var(--accent)" },
  [Group.CODE]: { label: "Executable code", color: "var(--red)" },
  [Group.RODATA]: { label: "Read-only data", color: "var(--green)" },
  [Group.DATA]: { label: "Writable data", color: "var(--accent2)" },
  [Group.BSS]: { label: "Zero-init (no file bytes)", color: "var(--heap-color)" },
  [Group.TLS]: { label: "Thread-local", color: "var(--len)" },
  [Group.DEBUG]: { label: "Debug / symbols (not loaded)", color: "var(--dim)" },
  [Group.TABLE]: { label: "Section index", color: "var(--dim)" },
  [Group.RUNTIME]: { label: "Runtime only (not in the file)", color: "var(--stack)" },
};

// perm: memory permissions once loaded; "-" means not loaded into memory.
const SECTIONS = [
  { name: ".interp", group: Group.LINK, perm: "R", holds: "Path of the dynamic loader, e.g. /lib64/ld-linux-x86-64.so.2.", note: "The kernel reads this to know which program must start your program." },
  { name: ".note.gnu.property", group: Group.META, perm: "R", holds: "Feature flags such as CET (IBT/SHSTK) and BTI.", note: "Tells the loader which hardening features the binary supports." },
  { name: ".note.gnu.build-id", group: Group.META, perm: "R", holds: "Unique hash identifying this exact build.", note: "Debuggers use it to find matching debug symbols." },
  { name: ".note.ABI-tag", group: Group.META, perm: "R", holds: "Minimum OS/kernel ABI required.", note: "" },
  { name: ".gnu.hash", group: Group.LINK, perm: "R", holds: "Hash table for fast symbol lookup in the dynamic symbol table.", note: "Replaces the older .hash section." },
  { name: ".dynsym", group: Group.LINK, perm: "R", holds: "Symbols imported from / exported to shared libraries (e.g. printf).", note: "A small subset of .symtab, kept at runtime." },
  { name: ".dynstr", group: Group.LINK, perm: "R", holds: "Names for .dynsym entries as NUL-terminated strings.", note: "" },
  { name: ".gnu.version / .gnu.version_r", group: Group.LINK, perm: "R", holds: "Symbol versioning, e.g. printf@GLIBC_2.2.5.", note: "Lets a library keep several versions of one function." },
  { name: ".rela.dyn", group: Group.LINK, perm: "R", holds: "Relocations the loader must patch at startup (mostly .got and .data pointers).", note: "Needed because PIE binaries load at a random base address." },
  { name: ".rela.plt", group: Group.LINK, perm: "R", holds: "Relocations for lazily bound library function calls.", note: "" },
  { name: ".init", group: Group.CODE, perm: "RX", holds: "Tiny code stub run once before main (calls constructors).", note: "Legacy; modern code uses .init_array." },
  { name: ".plt / .plt.sec / .plt.got", group: Group.CODE, perm: "RX", holds: "Procedure Linkage Table: trampolines that jump to library functions through .got.", note: "Each call to printf goes call printf@plt then jmp *GOT entry." },
  { name: ".text", basic: true, group: Group.CODE, perm: "RX", holds: "Your compiled machine code (functions, including main and _start).", note: "Read + execute, never writable (W^X). Writing to it is a segfault." },
  { name: ".fini", group: Group.CODE, perm: "RX", holds: "Code stub run once at exit (destructors).", note: "Legacy; modern code uses .fini_array." },
  { name: ".rodata", basic: true, group: Group.RODATA, perm: "R", holds: "String literals, const globals, switch jump tables, float constants.", note: "Writing to a string literal through a char* is undefined behavior and usually segfaults." },
  { name: ".eh_frame_hdr / .eh_frame", group: Group.RODATA, perm: "R", holds: "Stack-unwinding tables (DWARF CFI) for exceptions, backtraces, and profilers.", note: "Present even in C because of -fasynchronous-unwind-tables." },
  { name: ".gcc_except_table", group: Group.RODATA, perm: "R", holds: "C++ exception landing-pad tables (LSDA).", note: "Only in C++ (or C with -fexceptions)." },
  { name: ".tdata", group: Group.TLS, perm: "RW", holds: "Initial values for thread-local variables (_Thread_local / thread_local).", note: "Copied into each new thread's TLS block. Described by the PT_TLS segment." },
  { name: ".tbss", group: Group.TLS, perm: "RW", holds: "Zero-initialized thread-local variables.", note: "Occupies no file space and no space in the main image: only in each thread's TLS block." },
  { name: ".init_array", group: Group.DATA, perm: "RW", holds: "Array of function pointers run before main (C constructors, C++ global ctors).", note: "Becomes read-only after relocation via RELRO." },
  { name: ".fini_array", group: Group.DATA, perm: "RW", holds: "Array of function pointers run at exit.", note: "" },
  { name: ".data.rel.ro", group: Group.DATA, perm: "RW", holds: "Const data containing pointers that need relocation (vtables, const tables of pointers).", note: "Made read-only after startup by RELRO." },
  { name: ".dynamic", group: Group.LINK, perm: "RW", holds: "Table the loader reads: needed libs (DT_NEEDED), symbol tables, relocation addresses.", note: "" },
  { name: ".got", group: Group.DATA, perm: "RW", holds: "Global Offset Table: resolved addresses of global variables and functions.", note: "With full RELRO (-z now) it is read-only after startup." },
  { name: ".got.plt", group: Group.DATA, perm: "RW", holds: "GOT entries used by the PLT for lazy binding.", note: "Classic target for GOT-overwrite attacks, hence full RELRO." },
  { name: ".data", basic: true, group: Group.DATA, perm: "RW", holds: "Global and static variables with a non-zero initial value.", note: "The initial bytes are stored in the file and copied into memory." },
  { name: ".bss", basic: true, group: Group.BSS, perm: "RW", holds: "Global and static variables initialized to zero or left uninitialized.", note: "Only a size in the header. The kernel gives zero-filled pages, so the file stays small." },
  { name: ".comment", group: Group.DEBUG, perm: "-", holds: "Compiler version string, e.g. GCC: (Ubuntu 13.2.0).", note: "Not loaded. Strip removes it." },
  { name: ".debug_info / _abbrev / _line / _str / _aranges ...", group: Group.DEBUG, perm: "-", holds: "DWARF debug info: types, variable names, line-number maps (-g).", note: "Often larger than the code. Not loaded. Removed by strip." },
  { name: ".symtab", group: Group.DEBUG, perm: "-", holds: "Full symbol table (all functions and globals, including static ones).", note: "Used by nm, gdb. Not loaded. Removed by strip." },
  { name: ".strtab", group: Group.DEBUG, perm: "-", holds: "Names for .symtab entries.", note: "" },
  { name: ".shstrtab", group: Group.TABLE, perm: "-", holds: "Names of the sections themselves (.text, .data, ...).", note: "" },
];

// Regions the kernel/allocator create at run time. They have no bytes in the
// file; they are listed after the file contents only to show where they appear.
const RUNTIME_REGIONS = [
  { name: "[heap]", group: Group.RUNTIME, address: "0x555555559000", perm: "RW", holds: "Memory from malloc/new. Starts empty, right after .bss (random gap with ASLR), and grows toward higher addresses via brk. Large requests use mmap instead.", note: "Not in the file: 0 bytes on disk. Created and resized while the program runs." },
  { name: "[mmap region: shared libraries]", group: Group.RUNTIME, address: "0x7ffff7dd0000", perm: "RX / R / RW", holds: "libc.so, ld.so and other shared libraries, each with its own .text/.rodata/.data/.bss, plus large malloc blocks and mmap'd files.", note: "Placed by the dynamic loader at run time, far above the heap." },
  { name: "[stack]", group: Group.RUNTIME, address: "0x7ffffffde000", perm: "RW", holds: "Stack frames: local variables, arguments, return addresses. Grows toward lower addresses, at the top of the address space. Initially holds argv, envp and auxv.", note: "Not in the file. The kernel creates it for the main thread (limit set by ulimit -s, usually 8 MB). PT_GNU_STACK only says it is non-executable." },
];

// Illustrative addresses. A PIE binary is loaded at a random base (ASLR); gdb
// turns ASLR off and uses 0x555555554000. Offsets are from readelf -S on hello.
const EXAMPLE_BASE_ADDRESS = 0x555555554000n;
const SECTION_OFFSETS = {
  ".interp": 0x318n, ".note.gnu.property": 0x338n, ".note.gnu.build-id": 0x368n,
  ".note.ABI-tag": 0x38cn, ".gnu.hash": 0x3b0n, ".dynsym": 0x3d8n, ".dynstr": 0x480n,
  ".gnu.version / .gnu.version_r": 0x510n, ".rela.dyn": 0x550n, ".rela.plt": 0x628n,
  ".init": 0x1000n, ".plt / .plt.sec / .plt.got": 0x1020n, ".text": 0x1060n, ".fini": 0x1194n,
  ".rodata": 0x2000n, ".eh_frame_hdr / .eh_frame": 0x2020n, ".init_array": 0x3db8n,
  ".fini_array": 0x3dc0n, ".dynamic": 0x3dc8n, ".got": 0x3fb8n, ".data": 0x4000n, ".bss": 0x4020n,
};

function exampleAddress(section) {
  if (section.address) return section.address;
  const offset = SECTION_OFFSETS[section.name];
  if (offset === undefined) return null;
  return "0x" + (EXAMPLE_BASE_ADDRESS + offset).toString(16);
}

const SEGMENTS = [
  { type: "PT_LOAD", perm: "R", text: "headers, .interp, .dynsym, .rela.*" },
  { type: "PT_LOAD", perm: "RX", text: ".init, .plt, .text, .fini" },
  { type: "PT_LOAD", perm: "R", text: ".rodata, .eh_frame" },
  { type: "PT_LOAD", perm: "RW", text: ".init_array, .got, .data, .bss" },
  { type: "PT_TLS", perm: "R", text: ".tdata, .tbss (template for each thread)" },
  { type: "PT_GNU_RELRO", perm: "R", text: ".init_array, .dynamic, .got made read-only after relocation" },
  { type: "PT_GNU_STACK", perm: "RW", text: "no execute flag: stack is non-executable (NX)" },
];

const detailEl = document.getElementById("detail");
const fileLayoutEl = document.getElementById("fileLayout");
const legendEl = document.getElementById("legend");
const modeButtons = document.querySelectorAll(".mode-btn");

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderLegend() {
  Object.values(Group).forEach((group) => {
    const info = GROUP_INFO[group];
    const item = makeElement("span");
    const dot = makeElement("span", "dot");
    dot.style.background = info.color;
    item.append(dot, document.createTextNode(info.label));
    legendEl.append(item);
  });
}

function renderDetail(section) {
  detailEl.replaceChildren();
  const info = GROUP_INFO[section.group];
  detailEl.append(makeElement("h3", "mono", section.name));
  detailEl.append(makeElement("p", "sec-tag", `${info.label} | memory permissions: ${section.perm === "-" ? "not loaded" : section.perm}`));
  const address = exampleAddress(section);
  if (address !== null) detailEl.append(makeElement("p", "sec-tag", `Example address in memory: ${address}`));
  detailEl.append(makeElement("p", "", section.holds));
  if (section.note) detailEl.append(makeElement("p", "sec-note", section.note));

  const segmentsTitle = makeElement("h4", "adv-only", "Segments (program headers)");
  detailEl.append(segmentsTitle);
  const list = makeElement("ul", "sec-segments adv-only");
  SEGMENTS.forEach((segment) => {
    list.append(makeElement("li", "", `${segment.type} [${segment.perm}]: ${segment.text}`));
  });
  detailEl.append(list);
}

function appendSectionRow(section) {
  const row = makeElement("button", "file-chunk");
  if (!section.basic && section.group !== Group.RUNTIME) row.classList.add("adv-only");
  row.type = "button";
  row.style.borderLeftColor = GROUP_INFO[section.group].color;
  const address = exampleAddress(section);
  row.append(makeElement("span", "mono", section.name));
  row.append(makeElement("span", "file-addr", address === null ? "" : address));
  row.append(makeElement("span", "file-perm", section.perm));
  row.addEventListener("click", () => {
    fileLayoutEl.querySelectorAll(".file-chunk.active").forEach((el) => el.classList.remove("active"));
    row.classList.add("active");
    renderDetail(section);
  });
  fileLayoutEl.append(row);
  return row;
}

function renderFileLayout() {
  fileLayoutEl.append(makeElement("div", "file-chunk file-fixed adv-only", "ELF header + program header table"));
  let selectedFirst = false;
  SECTIONS.forEach((section) => {
    const row = appendSectionRow(section);
    if (section.basic && !selectedFirst) {
      row.click();
      selectedFirst = true;
    }
  });
  fileLayoutEl.append(makeElement("div", "file-chunk file-fixed adv-only", "Section header table"));

  fileLayoutEl.append(makeElement("div", "file-divider", "Below: created at run time, NOT stored in the file"));
  RUNTIME_REGIONS.forEach((region) => {
    appendSectionRow(region).classList.add("file-runtime");
  });
}

renderLegend();
renderFileLayout();

// Basic mode hides everything marked .adv-only via a CSS rule keyed on data-mode.
function setMode(mode) {
  document.body.dataset.mode = mode;
  modeButtons.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.modeValue === mode));
  });
  // Keep the detail panel in sync if the selected section was just hidden.
  const active = fileLayoutEl.querySelector(".file-chunk.active");
  if (active && active.offsetParent === null) {
    fileLayoutEl.querySelector(".file-chunk:not(.adv-only):not(.file-fixed)").click();
  }
}

modeButtons.forEach((button) => {
  button.addEventListener("click", () => setMode(button.dataset.modeValue));
});
