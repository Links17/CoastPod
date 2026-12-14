/* Silent display sequence. All times are relative to a free-running timer.
 * The host preview calls this identical Thumb function in an emulator. */
typedef unsigned int u32;
typedef unsigned short u16;
typedef unsigned char u8;
#define FRAME ((u16 *)0x20011000u)
#define DARK 0x10e6u
#define SKY 0x7e7fu
#define WHITE 0xffffu
#define COUNT 19u
struct Lyrics { u32 at[COUNT]; u8 glyphs[COUNT][14][72]; };
extern const struct Lyrics lines;
extern const u16 art[160 * 128];

static void rect(u32 x,u32 y,u32 w,u32 h,u16 color) {
    for (u32 j=0;j<h;j++)
        for (u32 i=0;i<w;i++) FRAME[(y+j)*160+x+i]=__builtin_bswap16(color);
}

static void line(u32 index,u32 y,u16 fg,u16 bg) {
    if(index>=COUNT) return;
    u16 colors[16];
    for (u32 i=0;i<16;i++) {
        u32 inv=15-i;
        u32 r=((fg>>11)*i+(bg>>11)*inv)/15;
        u32 g=(((fg>>5)&63)*i+((bg>>5)&63)*inv)/15;
        u32 b=((fg&31)*i+(bg&31)*inv)/15;
        colors[i]=__builtin_bswap16((r<<11)|(g<<5)|b);
    }
    for(u32 j=0;j<14;j++) for(u32 x=0;x<72;x++) {
        u8 n=lines.glyphs[index][j][x];
        u16 *p=&FRAME[(j+y)*160+8+2*x];
        p[0]=colors[n>>4]; p[1]=colors[n&15];
    }
}

static void clock_text(u32 x,u32 sec) {
    static const u8 font[11][5]={
      {62,65,65,65,62},{0,66,127,64,0},{98,81,73,73,70},{34,65,73,73,54},
      {24,20,18,127,16},{39,69,69,69,57},{62,73,73,73,48},{1,113,9,5,3},
      {54,73,73,73,54},{6,73,73,73,62},{0,0,36,0,0}};
    u8 glyph[]={sec/60,10,sec/10%6,sec%10};
    for(u32 k=0;k<4;k++)for(u32 i=0;i<5;i++)for(u32 j=0;j<7;j++)
        if(font[glyph[k]][i]&(1<<j))FRAME[(117+j)*160+x+k*6+i]=__builtin_bswap16(0xc6feu);
}

__attribute__((noinline,used)) u32 render_frame(u32 ms) {
    ms%=107064;
    u32 cue=0;
    while(cue<COUNT && lines.at[cue]<=ms)cue++;
    u32 expanded=(cue>=4 && cue<7)||(cue>=11 && cue<13)||(cue>=17 && cue<19);
    u32 header=expanded?20:89;
    for(u32 n=0;n<160*header;n++)FRAME[n]=art[n];
    rect(0,header,160,128-header,DARK);
    if(expanded) {
        rect(0,55,160,19,0x19ce);
        rect(2,58,2,13,SKY);
        line(cue-3,21,0x6bb2,DARK);
        line(cue-2,38,0xadfa,DARK);
        line(cue-1,57,WHITE,0x19ce);
        line(cue,76,0xadfa,DARK);
        line(cue+1,93,0x6bb2,DARK);
    } else if(cue) line(cue-1,91,WHITE,DARK);
    else for(u32 n=160*89;n<160*108;n++)FRAME[n]=art[n];
    u32 fill=ms*142/107064;
    rect(7,110,146,2,0x42cc);
    rect(7,110,fill,2,SKY);
    rect(7+fill,109,4,4,WHITE);
    clock_text(7,ms/1000);clock_text(130,107);
    for(u32 i=0;i<7;i++) {
        u32 h=2+((ms/150*(i+3)+3*i)%7);
        rect(67+i*4,124-h,2,h,SKY);
    }
    return (expanded<<8)|cue;
}
