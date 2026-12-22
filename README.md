# Learn Memory 2026

Interactive static visualizations for learning how variables, pointers, stack frames, heap allocations, Rust types, and ELF binary sections live in memory.

## Lessons

| # | Lesson | Lang | Summary |
|---|--------|------|---------|
| 01 | [Variables in Memory](variables-in-memory/) | C | Step-through stack layout with addresses, sizes, little-endian bytes, and pointers. |
| 02 | [Heap Memory in C](heap-memory/) | C | `malloc`, dereferencing, `free`, dangling-pointer fixes, and `sizeof` practices. |
| 03 | [Stack & Heap Visualizer](stack-heap-visualizer/) | C | Interactive sandbox with timeline playback, pointer arrows, `.text`/`.rodata`, generated C, and pseudo-assembly. |
| 04 | [Rust Memory Layout](rust-memory-layout/) | Rust | Stack words and heap allocations for scalars, slices, `Vec`, maps, smart pointers, interior mutability, enums, and `Option` niches. |
| 05 | [Binary Sections](binary-sections/) | C | ELF sections (`.text`, `.rodata`, `.data`, `.bss`, `.got`, `.eh_frame`, debug, etc.), permissions, and process memory mapping. |

## Local Development

Uses Python 3 standard library only (no build step or package manager required):

```bash
./scripts/dev.sh
```

Serves at `http://127.0.0.1:8000/` with live reload. Pass `--host` or `--port` to override:

```bash
./scripts/dev.sh --host 0.0.0.0 --port 3000
```

To inspect the real ELF binary used by lesson 05 (requires `gcc` and binutils):

```bash
./binary-sections/inspect-sections.sh
```

## Build & Deploy

```bash
./scripts/build.sh
```

Outputs the static site to `_site/` (override with `OUTPUT_DIR`). Pushes to `main` deploy automatically to GitHub Pages via [.github/workflows/deploy.yml](.github/workflows/deploy.yml).

## Project Structure

- `index.html`, `css/style.css` — landing page and shared styles.
- `<topic>/` — standalone lesson directories copied into `_site/` when they contain `index.html`.
- `scripts/` — `dev.sh`, `dev-server.py`, and `build.sh`.

All addresses and layouts shown in the lessons are simplified for teaching.
