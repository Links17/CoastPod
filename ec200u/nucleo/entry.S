.syntax unified
.cpu cortex-m4
.thumb
.section .vectors,"a"
.word 0x20020000
.word start
.rept 14
.word trapped
.endr
.section .rodata.image,"a"
.global art
art:
.incbin "coast160.bin"
.balign 4
.global lines
lines:
.incbin "lines.bin"
.balign 4
