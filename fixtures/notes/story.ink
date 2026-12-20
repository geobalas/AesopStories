// ═══ story-graph · notes ═══
// Sam is 31, a night-shift nurse. Talks in short bursts.
//
// Act 1: the power cut. Act 2: the stairwell.
//// a note line that starts with two slashes
// */ { # -> END
// Ünïcödé — 「メモ」 ✓

// An ordinary comment after the notes.
VAR met = false

-> sam_start

=== sam_start ===
Lights just went out here. # from:sam
* [Are you okay?]
    ~ met = true
    Yeah. Just dark. # from:sam
* [Where are you?]
    Third floor. # from:sam
-
Talk later. # from:sam # ending:dark
-> END
