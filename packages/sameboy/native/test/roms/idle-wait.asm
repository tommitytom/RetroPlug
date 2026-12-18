; The wait-loop skip's test ROM (docs/handheld-perf-design.md section 5). A timer interrupt writes three APU
; registers and toggles F2 every 16 ticks. The byte at $014F (outside the header checksum, inside only the global
; checksum, which SameBoy does not check) selects the loop:
;   0 two-flag wait, 1 poll LY, 2 write HRAM, 3 two-flag wait with IME clear, 4 flag-set exit that reads LY, writes
;   NR22 and leaves F2 set (the ISR toggles it, so this path recurs), 5 serial-armed two-flag wait (the serial ISR
;   sets the flag, so a host byte the pump delivers ends the wait), 6 halt loop woken by the serial ISR, counting its
;   wake-ups in WRAM, 7 joypad-only wait whose pad ISR and poll loop publish the button group to NR21, 8 pure wait
;   whose exit path re-enters its head with the LY value it just read (one accepted variant plus one rejected variant
;   per new LY value), 9 pure wait whose exit advances a context counter in DE, so the same head keeps taking states
;   the cache has not seen, more of them than the per-pc variant cap: that is the case that exercises replacement,
;   10 wait whose loop contains a `di ... ei` pair, so boundaries inside it run with interrupts off, 11 serial-armed
;   wait whose exit advances a wake counter in DE (so every wake is a new head state, and therefore a fresh
;   verification) and whose wait iteration is long enough that one verification spans most of an audio sample,
;   12 the two-flag wait of case 0 that switches the CPU to double speed at its eighth wake (the test sets the header's
;   CGB flag for it) and goes back to the same wait.
; Every case that expects the interrupt's APU writes arms the APU and the timer through .arm_timer_audio; the cases
; that only poll or write RAM leave them off, so their loops see no interrupt at all.
; The test patches $014F after loading, so one built image covers every case. The .gb is built, never committed.

INCLUDE "hardware.inc"

DEF CASE_BYTE   EQU $014F
DEF W_F1        EQU $C000
DEF W_F2        EQU $C001
DEF H_COUNTER   EQU $FF80
DEF H_ISR_TICKS EQU $FF81
DEF H_UP        EQU $FF82
DEF H_LAST      EQU $FF83
DEF W_WAKES     EQU $C010

SECTION "Header", ROM0[$100]
    nop
    jp Start
    ds $150 - @, 0

SECTION "Timer", ROM0[$50]
    jp TimerIsr

SECTION "Serial", ROM0[$58]
    jp SerialIsr

SECTION "Joypad", ROM0[$60]
    jp JoypadIsr

SECTION "Code", ROM0[$150]
Start:
    di
    ld sp, $FFFE
    xor a
    ldh [rIF], a
    ldh [rTMA], a
    ldh [rTIMA], a
    ld hl, W_F1
    ld [hl], 0
    inc hl
    ld [hl], 0
    ldh [H_COUNTER], a
    ldh [H_ISR_TICKS], a

    ld a, [CASE_BYTE]
    and $0F
    cp 1
    jp z, .poll_ly
    cp 2
    jp z, .write_ram
    cp 3
    jp z, .disabled
    cp 4
    jp z, .write_apu_exit
    cp 5
    jp z, .serial_wait
    cp 6
    jp z, .halt_wait
    cp 7
    jp z, .button_wait
    cp 8
    jp z, .variant_wait_case
    cp 9
    jp z, .context_wait_case
    cp 10
    jp z, .ime_wait_case
    cp 11
    jp z, .serial_context_case
    cp 12
    jp z, .speed_case
    ; case 0 (and any unknown byte): the two-flag wait
    call .arm_timer_audio
    ld a, IEF_TIMER
    ldh [rIE], a
    ei
.wait:
    xor a
    ld hl, W_F1
    or [hl]
    jp nz, .wait
    xor a
    ld hl, W_F2
    or [hl]
    jp z, .wait
.fired:
    ld a, $A5
    ldh [rNR22], a
    xor a
    ld hl, W_F1
    ld [hl], a
    ld hl, W_F2
    ld [hl], a
    jr .wait

; Shared setup: the APU on, its registers writable, and the timer overflowing every 4096 T-cycles. Reached only by
; call, so no case falls into it.
.arm_timer_audio:
    ld a, AUDENA_ON
    ldh [rNR52], a
    ld a, $FF
    ldh [rNR51], a
    ld a, $77
    ldh [rNR50], a
    ld a, $80
    ldh [rNR11], a
    ld a, $F0
    ldh [rNR12], a
    xor a
    ldh [rNR13], a
    ld a, $87
    ldh [rNR14], a
    ld a, $05
    ldh [rTAC], a
    ret

.poll_ly:
    ld a, IEF_TIMER
    ldh [rIE], a
    ei
.poll:
    ldh a, [rLY]
    xor a
    jr .poll

.write_ram:
    ld a, IEF_TIMER
    ldh [rIE], a
    ei
.write:
    xor a
    ldh [H_COUNTER], a
    jr .write

.disabled:
    di
    xor a
    ldh [rIE], a
    ld hl, W_F1
    ld [hl], a
    ld hl, W_F2
    ld [hl], a
.disabled_wait:
    xor a
    ld hl, W_F1
    or [hl]
    jp nz, .disabled_wait
    xor a
    ld hl, W_F2
    or [hl]
    jp z, .disabled_wait
    jr .disabled_wait

.write_apu_exit:
    call .arm_timer_audio
    ld a, IEF_TIMER
    ldh [rIE], a
    ei
    xor a
    ld hl, W_F2
    ld [hl], a
.wait4:
    xor a
    ld hl, W_F2
    or [hl]
    jp z, .wait4
    ldh a, [rLY]
    ld a, $5A
    ldh [rNR22], a
    xor a
    jr .wait4

; Case 5: the two-flag wait, but the flag is the serial ISR's and the port is armed as a slave (external clock), so a
; byte the wrapper's pump delivers ends the wait. The loop's registers never change and it reads only the RAM flag,
; so it is a skippable wait whose byte must still land at its block offset.
.serial_wait:
    ld a, IEF_SERIAL
    ldh [rIE], a
    xor a
    ldh [rIF], a
    ld hl, W_F1
    ld [hl], a
    ld hl, W_F2
    ld [hl], a
    ld a, $80
    ldh [rSC], a
    ei
.serial_loop:
    xor a
    ld hl, W_F1
    or [hl]
    jp z, .serial_loop
    ; The ISR set the flag and re-armed the port; clear it and keep waiting, so one byte is one wake-up.
    xor a
    ld [hl], a
    ld a, $80
    ldh [rSC], a
    jr .serial_loop

; Case 6: `halt`, then read the flag the serial ISR sets, and count the wake-ups in WRAM. While the CPU is halted a
; GB_run reads nothing, writes nothing and changes no register (sm83_cpu.c's GB_cpu_run), so the detector must not take
; that state as a loop head: a zero-read verdict would match every later visit, the skip would then run from the resume
; pc to the next interrupt forever, and the wake path would never count anything.
.halt_wait:
    ld a, IEF_SERIAL
    ldh [rIE], a
    xor a
    ldh [rIF], a
    ld hl, W_F1
    ld [hl], a
    ld hl, W_WAKES
    ld [hl], a
    ld a, $80
    ldh [rSC], a
    ei
.halt_loop:
    halt
    ld a, [W_F1]
    and a
    jr z, .halt_loop
    ld hl, W_WAKES
    inc [hl]
    xor a
    ld [W_F1], a
    ld a, $80
    ldh [rSC], a
    jr .halt_loop

; Case 7: the joypad-only wait. Only the pad's interrupt is armed, so nothing is pending between presses and the skip
; runs to a block's end: a press queued at offset 0 has to be applied there, not skipped past, or its queue entry stays
; at 0 for every later block and the ROM never wakes at all. The pad ISR publishes the button group's low nibble to
; NR21, and the main loop then polls until it has read the pad up 128 times running before publishing $FF: SameBoy's
; bounce emulation randomises a read for about 2 ms after an edge, so one read cannot tell us the release. Both
; publishers write only when the value differs from the last one, so that window's repeated interrupts repeat nothing.
.button_wait:
    call .arm_timer_audio
    ld a, $10
    ldh [rP1], a            ; select the button group, so the pad's lines read low when pressed
    ld a, IEF_HILO
    ldh [rIE], a
    xor a
    ldh [rIF], a
    ldh [H_UP], a
    ld a, $F0
    ldh [H_LAST], a         ; nothing published yet
    xor a
    ld hl, W_F1
    ld [hl], a
    ei
.button_loop:
    xor a
    ld hl, W_F1
    or [hl]
    jp z, .button_loop
    xor a
    ld [hl], a
    ; The pad interrupt published the press; poll until the button has read up 128 times running.
.button_poll:
    ld a, $10
    ldh [rP1], a
    ldh a, [rP1]
    and $0F
    cp $0F
    jr z, .button_up
    xor a
    ldh [H_UP], a
    jr .button_poll
.button_up:
    ldh a, [H_UP]
    inc a
    ldh [H_UP], a
    cp $80
    jr nz, .button_poll
    ld a, $FF              ; the release
    ld hl, H_LAST
    cp [hl]
    jr z, .button_quiet
    ld [hl], a
    ldh [rNR21], a
.button_quiet:
    xor a
    ldh [H_UP], a
    jr .button_loop

; Case 8: a pure wait whose two heads are re-entered by the exit path with the LY value it just read in `a`, so every
; exit iteration is a state neither head has seen. Each such state verifies as a rejection (the LY read is IO), the
; per-pc budget of four variants fills with one accepted and three rejected, and the next new state exhausts the head.
; The pure state must still skip once that has happened: an exhausted head spends its budget, it does not forget the
; accepted variant already cached for it.
.variant_wait_case:
    call .arm_timer_audio
    ld a, IEF_TIMER
    ldh [rIE], a
    xor a
    ld hl, W_F2
    ld [hl], a
    ei
.variant_wait:
    or [hl]
    jr z, .variant_wait
    ldh a, [rLY]
    jr .variant_wait

; Case 9: the pure wait with a context counter in DE that each exit advances, so every context is a head state the
; cache has not seen before. More contexts than the per-pc variant cap is what exercises replacement: an old variant
; has to make way so the new context can be accepted and skipped, or the head would go quiet after four contexts.
.context_wait_case:
    call .arm_timer_audio
    ld a, IEF_TIMER
    ldh [rIE], a
    xor a
    ld hl, W_F2
    ld [hl], a
    ld de, 0
    ei
.context_wait:
    ld a, [hl]
    and a
    jr z, .context_wait
    xor a
    ld [hl], a
    inc de
    jr .context_wait

; Case 10: a wait loop with a `di ... ei` pair inside it. `di` takes effect at once and `ei` only after the next
; instruction, so three of the loop's boundaries run with interrupts off: after the `di`, after the read that follows
; it, and after the `ei`, whose one-instruction delay has not run yet. The loop itself writes nothing and reads only
; WRAM, so a verifier that looks for reads and writes alone accepts it - but a replay executes nothing, so `ime` would
; stay as the `ei` left it and the timer interrupt raised in that critical section would be dispatched at the `di`
; boundary instead: the ISR's NR12 / NR13 / NR14 writes and the exit path's NR22 write would all land early. The
; boundary rule refuses the verdict.
.ime_wait_case:
    call .arm_timer_audio
    ld a, IEF_TIMER
    ldh [rIE], a
    xor a
    ldh [rIF], a
    ld hl, W_F2
    ld [hl], a
    ei
    ld a, [hl]             ; the instruction after the `ei`, so it takes the delay and the loop's `di` does not cancel it
.ime_wait:
    di
    ld a, [hl]
    ei
    and a
    jr z, .ime_wait
    ld a, $5A
    ldh [rNR22], a
    xor a
    ld [hl], a
    jr .ime_wait

; Case 11: the serial-armed wait, but the exit advances a wake counter in DE, so every wake-up is a head state the
; cache has not seen and therefore a fresh verification, and the wait iteration carries twelve nops so one verification
; spans most of an audio sample. A byte the host sends while that verification runs must still reach the port at its
; own offset: the verifier stops at the same target the skip does.
.serial_context_case:
    ld a, IEF_SERIAL
    ldh [rIE], a
    xor a
    ldh [rIF], a
    ld hl, W_F1
    ld [hl], a
    ld de, 0
    ld a, $80
    ldh [rSC], a
    ei
.serial_context_loop:
    ld a, [hl]
    and a
    jr nz, .serial_context_wake
    ; Twelve nops, so one iteration (and therefore one verification) spans most of an audio sample: a byte due inside
    ; it is what the verifier's target has to catch. The head still recurs within the 16-instruction history window.
    nop
    nop
    nop
    nop
    nop
    nop
    nop
    nop
    nop
    nop
    nop
    nop
    jr .serial_context_loop
.serial_context_wake:
    xor a
    ld [hl], a
    inc de
    ld a, $80
    ldh [rSC], a
    jr .serial_context_loop

; Case 12: the two-flag wait of case 0, whose exit counts its wakes in WRAM and at the eighth switches the CPU to double
; speed, then goes back to the same wait. The head's registers and reads are the same at both speeds, so a verdict
; recorded in single speed matches the double-speed head by state and reads alone: only its clock speed tells the two
; apart. The test sets the header's CGB flag, since KEY1 does nothing in the DMG-compatible mode the other cases run in.
; The wake count wraps, so the cart switches back 256 wakes on: about four seconds of double speed, past any test's run.
.speed_case:
    call .arm_timer_audio
    xor a
    ld [W_WAKES], a
    ld a, IEF_TIMER
    ldh [rIE], a
    ei
.speed_wait:
    xor a
    ld hl, W_F1
    or [hl]
    jp nz, .speed_wait
    xor a
    ld hl, W_F2
    or [hl]
    jp z, .speed_wait
    xor a
    ld [hl], a
    ld hl, W_WAKES
    inc [hl]
    ld a, [hl]
    cp 8
    jr nz, .speed_wait
    ; The switch: interrupts off, neither pad group selected (a held button in a selected group would end the `stop`
    ; by the pad instead), KEY1's prepare bit, then `stop`.
    di
    ld a, P1F_5 | P1F_4
    ldh [rP1], a
    ld a, KEY1F_PREPARE
    ldh [rKEY1], a
    stop
    ei
    jr .speed_wait

; The serial ISR's NR23 write is the marker the serial-timing test times: it lands at whatever offset the byte the
; wrapper's pump delivered reached the port, so the test can hold that the skip did not move it.
SerialIsr:
    push af
    ld a, 1
    ld [W_F1], a
    ld a, $80
    ldh [rSC], a
    ld a, $69
    ldh [rNR23], a
    pop af
    reti

JoypadIsr:
    push af
    push hl
    ldh a, [rP1]
    and $0F
    cp $0F                 ; no button down: nothing to publish (the bounce window reads up mostly)
    jr z, .pad_done
    or $F0
    ld hl, H_LAST
    cp [hl]
    jr z, .pad_done
    ld [hl], a
    ldh [rNR21], a
.pad_done:
    ld a, 1
    ld [W_F1], a
    pop hl
    pop af
    reti

TimerIsr:
    push af
    push hl
    ldh a, [H_COUNTER]
    inc a
    ldh [H_COUNTER], a
    ld h, a
    ldh [rNR13], a
    and $0F
    or $80
    ldh [rNR14], a
    ld a, h
    and $0F
    or $F0
    ldh [rNR12], a

    ldh a, [H_ISR_TICKS]
    inc a
    ldh [H_ISR_TICKS], a
    and $0F
    jr nz, .done
    ld a, [W_F2]
    xor 1
    ld [W_F2], a
.done:
    pop hl
    pop af
    reti
