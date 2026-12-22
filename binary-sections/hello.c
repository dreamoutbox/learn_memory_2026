/*
 * Tutorial program for the Binary Sections page.
 * One variable per interesting section so each can be found with readelf/nm.
 *
 * Build and run:
 *   gcc -g -o binary-sections/hello binary-sections/hello.c && ./binary-sections/hello
 * Or use: ./binary-sections/inspect-sections.sh
 */
#include <stdio.h>

int initialized = 42;                   /* .data  */
int zeroed;                             /* .bss   */
const char *message = "Hello, World!";  /* literal in .rodata, pointer in .data */

int main(void) {                        /* code in .text */
    int local = 1;                      /* stack, only exists at run time */
    printf("%s %d %d %d\n", message, initialized, zeroed, local);
    return 0;
}
