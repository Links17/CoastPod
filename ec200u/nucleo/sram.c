/*
 * CoastPod standalone display check for NUCLEO-F413ZH + ST7735 TFT Shield.
 * After hardware reset use 16 MHz HSI. No Flash, USB, UART or audio code.
 * Native scan and wiring: https://forumschinese.quectel.com/t/topic/16929
 * Slow GPIO and continuous RAMWR: https://forumschinese.quectel.com/t/topic/17007
 */
typedef unsigned char u8;
typedef unsigned int u32;
#define REG(addr) (*(volatile u32 *)(addr))
#define PORT_A 0x40020000u
#define PORT_D 0x40020c00u
#define PORT_F 0x40021400u
#define BIT(n) (1u << (n))
#define BSRR(port) REG((port) + 0x18u)
#define CLK 5
#define MOSI 7
#define CS 14
#define DC 12
#define STATUS REG(0x20010000u)
#define HOLD_BARS REG(0x20010004u)
#define HEARTBEAT REG(0x20010008u)
extern const u8 art[160 * 128 * 2];

static inline void settle(void) {
    __asm volatile("nop\nnop\nnop\nnop\nnop\nnop\nnop\nnop" ::: "memory");
}

static void wait_ms(u32 ms) {
    REG(0xe000e014u) = 15999;
    REG(0xe000e018u) = 0;
    REG(0xe000e010u) = 5;
    while (ms--) {
        while (!(REG(0xe000e010u) & BIT(16))) {}
    }
    REG(0xe000e010u) = 0;
}

static void output(u32 port, u32 pin) {
    const u32 n = pin * 2;
    REG(port + 4) &= ~BIT(pin);
    REG(port + 8) = (REG(port + 8) & ~(3u << n)) | BIT(n);
    REG(port + 12) &= ~(3u << n);
    REG(port) = (REG(port) & ~(3u << n)) | BIT(n);
}

static void setup_pins(void) {
    REG(0x40023830u) |= BIT(0) | BIT(3) | BIT(5);
    (void)REG(0x40023830u);
    BSRR(PORT_D) = BIT(CS);
    BSRR(PORT_F) = BIT(DC);
    BSRR(PORT_A) = BIT(CLK + 16) | BIT(MOSI + 16);
    output(PORT_D, CS);
    output(PORT_F, DC);
    output(PORT_A, CLK);
    output(PORT_A, MOSI);
}

static void send(u8 byte) {
    for (u32 mask = 0x80; mask; mask >>= 1) {
        BSRR(PORT_A) = (byte & mask) ? BIT(MOSI) : BIT(MOSI + 16);
        settle();
        BSRR(PORT_A) = BIT(CLK);
        settle();
        BSRR(PORT_A) = BIT(CLK + 16);
    }
}

static void begin(u8 opcode) {
    BSRR(PORT_F) = BIT(DC + 16);
    BSRR(PORT_D) = BIT(CS + 16);
    settle();
    send(opcode);
    settle();
    BSRR(PORT_F) = BIT(DC);
    settle();
}
static void end(void) {
    __asm volatile("dsb" ::: "memory");
    settle();
    BSRR(PORT_D) = BIT(CS);
    settle();
}
static void command(u8 opcode) { begin(opcode); end(); }
static void range(u8 opcode, u8 lo, u8 hi) {
    begin(opcode);
    send(0); send(lo); send(0); send(hi);
    end();
}
static void init(void) {
    wait_ms(160);
    command(0x01);
    wait_ms(160);
    command(0x11);
    wait_ms(160);
    begin(0x3a); send(0x05); end();
    begin(0x36); send(0xc0); end();
    command(0x13);
    range(0x2a, 0, 131);
    range(0x2b, 0, 161);
    begin(0x2c);
    for (u32 i = 0; i < 132*162; i++) { send(0x10); send(0xc5); }
    end();
    command(0x29);
    wait_ms(100);
}

static void display(int bars) {
    range(0x2a, 2, 129);
    range(0x2b, 1, 160);
    begin(0x2c);
    for (u32 col = 0; col < 160; col++) {
        for (u32 row = 128; row != 0; row--) {
            if (bars) {
                const u32 rgb = col < 53 ? 0xf800 : col < 107 ? 0x07e0 : 0x001f;
                send(rgb >> 8);
                send(rgb);
            } else {
                const u8 *p = art + 2 * ((row - 1) * 160 + col);
                send(p[0]);
                send(p[1]);
            }
        }
    }
    end();
}

void trapped(void) {
    STATUS = 0x4350ffff;
    for (;;) __asm volatile("nop");
}

static void timeline(void);

void start(void) {
    __asm volatile("cpsid i");
    HEARTBEAT = 0;
    STATUS = 0x43500001;
    setup_pins();
    init();
    STATUS = 0x43500002;
    display(1);
    STATUS = 0x43500003;
    if (HOLD_BARS == 1) {
        while (HOLD_BARS == 1) {
            wait_ms(20);
            HEARTBEAT++;
        }
    } else {
        wait_ms(1700);
    }
    display(0);
    /* WFI made ST-LINK lose access before it could read the final stage. */
    STATUS = 0x43500004;
    if (HOLD_BARS == 2) timeline();
    for (;;) {
        wait_ms(20);
        HEARTBEAT++;
    }
}

/* TIM2 is 32-bit on F413. At reset the APB1 timer clock is 16 MHz.
 * https://github.com/STMicroelectronics/cmsis-device-f4/blob/master/Include/stm32f413xx.h */
extern u32 render_frame(u32 ms);
static void refresh(u32 top,u32 bottom) {
    const u8 *frame=(const u8 *)0x20011000u;
    range(0x2a,130-bottom,129-top);
    range(0x2b,1,160);
    begin(0x2c);
    for(u32 x=0;x<160;x++)for(u32 y=bottom;y>top;y--){
        const u8 *p=frame+2*((y-1)*160+x);
        send(p[0]);send(p[1]);
    }
    end();
}

static void timeline(void) {
    REG(0x40023840u)|=1;
    (void)REG(0x40023840u);
    REG(0x40000028u)=15999;
    REG(0x4000002cu)=107063;
    REG(0x40000014u)=1;
    REG(0x40000000u)=1;
    u32 prev=~0u, last=~0u;
    for(;;) {
        u32 ms=REG(0x40000024u);
        if(ms/150==last)continue;
        last=ms/150;
        u32 state=render_frame(ms);
        u32 top=((prev^state)&256)?20:prev==state?109:(state&256)?20:89;
        refresh(top,128);
        prev=state;
        HEARTBEAT++;
    }
}
