// Two-character fixture: Anna (starts unlocked) and Marek (unlocked by Anna's path).
// Exercises: lanes, roots via @root and <id>_start, unlock edge, every message tag,
// untimed busy + free, logout, kill, cross-lane divert, ending.

VAR told_marek = false
VAR marek_trusts = 0

-> start

=== start ===
Hey, are you there? # from:anna
My cousin Marek wants to talk to you. I gave him your number. # from:anna # unlock:marek
* [Sure, I'll message him.]
    Thanks. He's a bit intense. # from:anna
    ~ told_marek = true
* [Why me?]
    Because you answered. Nobody else does. # from:anna
-
Okay, I need to go quiet for a while. # from:anna # busy:anna:hiding
-> anna_wait

=== anna_wait ===
{told_marek:
    Did Marek message you yet? # from:anna # delay:20m
- else:
    I'm back. Sorry. # from:anna # delay:20m
}
+ [He did.] -> anna_relief
+ [Not yet.] -> anna_wait_again

=== anna_wait_again ===
Okay. I'll check again later. # from:anna # free:anna # logout
-> anna_wait

=== anna_relief ===
Good. Look after each other. # from:anna # typing:4s
# ending:together
-> END

=== marek_start ===
You're the one Anna told me about. # from:marek
I'm on the bridge. It's bad here. # from:marek # typing:6s
+ [Stay where you are.] -> marek_stay
+ [Run.] -> marek_run

=== marek_stay ===
~ marek_trusts += 1
Okay. Staying. # from:marek # busy:marek:watching-the-road:10m
Something's coming up the road. # from:marek
+ [Hide.] -> marek_hide
+ [Run now.] -> marek_run

=== marek_hide ===
{marek_trusts > 0:
    I trust you. Hiding under the truck. # from:marek
- else:
    Fine. Hiding. # from:marek
}
It walked past. # from:marek # delay:2m
-> anna_relief

=== marek_run ===
Running. # from:marek # checkpoint:marek_run:Marek runs: the bad path
They're faster than me. # from:marek # kill:marek
# ending:marek_lost
-> END

// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @root anna start
// @pos start 0 40
// @pos anna_wait 340 40
