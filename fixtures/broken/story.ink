// A story that breaks every validation rule on purpose (see expected-problems.txt).
VAR mood = 0
VAR score = 0
VAR asked = false

-> sam_start

=== sam_start ===
Hi, it's Sam. # from:sam
No sender on this line.
From a stranger. # from:zed
# unlock:kim
Wait a moment. # from:sam # delay:5x
Busy now. # from:sam # busy:sam:at:work
Two senders. # from:sam # from:sam
A strange tag. # from:sam # sparkle
# busy:sam:hiding
~ asked = true
~ score += 1
{asked: You asked.} # from:sam
<- a_thread
Where to? # from:sam
+ [Home] -> going_home
+ Plain reply -> sam_end
+ [Somewhere new] -> nowhere
+ [Kim] -> kim_chat

=== going_home ===
# ending:home
Almost there. # from:sam
-> END

=== sam_end ===
Goodbye. # from:sam # kill:sam
One more thing. # from:sam
# ending:lost
-> END

=== kim_chat ===
Hey, it's Kim. # from:kim
+ {mood > 1} [Cheer up] -> sam_end
+ {asked} [Ask again] -> going_home

=== lonely ===
Nobody comes here. # from:lee
And it just stops. # from:lee

// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @pos sam_start 0 0
// @pos removed_scene 300 0
