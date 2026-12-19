INCLUDE other_file.ink
// Parser torture fixture. NOT guaranteed to compile. Must round-trip byte-for-byte.
/* A block comment
   spanning several lines
   with a { brace and a # hash */
CONST MAX_TRIES = 3
VAR   spaced_var   =   "value with spaces"
VAR count = 0
LIST moods = calm, (nervous), panicked
EXTERNAL vibrate(ms)

Content before any knot. # from:anna
-> knot_one

TODO: rewrite this scene later

==knot_one
	Tab-indented line. # from:anna
	A line with an escaped \# hash and \{braces\}. # from:anna
	A line with glue <> # from:anna
	<> and the continuation. # from:anna
	Hello {spaced_var}, nice to {~see|meet} you. # from:anna
	{count > 0: You came back.|First time?} # from:anna   // trailing comment
	{&One|Two|{count: nested}|Four} # from:anna # delay:5s
	Weird spacing   #from:anna#delay:1m   #  typing:3s
	A tag with colons in the label. # from:anna # checkpoint:cp1:Label: with: colons
	* (opt_a) {count == 0} {not knot_two} [Labelled conditional choice] -> knot_two
	*   [Mixed] choice with trailing text
	    Body line. # from:anna
	    ** [Nested choice one]
	        Deep. # from:anna
	    ** [Nested choice two] -> DONE
	    -- (inner_gather) Inner gather with content. # from:anna
	+ Choice text without brackets -> knot_two
	- (outer) Gathered.  # from:anna
	-> knot_one.stitch_a

= stitch_a
Inside a stitch. # from:anna
~ count++
~ count += 2
~ temp local = count * 2
~ vibrate(200)
{
- count > 10:
    Big. # from:anna
- count > 5:
    {spaced_var == "x":
        Nested block. # from:anna
    }
    * [Choice inside a branch] -> knot_two
- else:
}
-> outer

=== knot_two ===
<- thread_knot
-> tunnel_knot ->
Back from the tunnel. # from:anna
{knot_two > 1: -> knot_one}
# ending:somewhere
-> END

=== function double(x) ===
~ return x * 2

=== thread_knot ===
Thread content. # from:anna
->->

=== tunnel_knot ===
Tunnel. # from:anna
->->

=== knot_with_params(a, b) ===
Params {a} and {b}. # from:anna
-> DONE

=== broken_knot ===
{ unclosed brace starts here # from:anna
* [Choice after a broken line] -> knot_one
}}} stray closers
Emoji 🧟 and accents àéî and RTL שלום. # from:anna

// A trailing comment that is NOT the layout block.

// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @root anna knot_one
// @pos knot_one 0 0
// @pos missing_knot 100 100
// @future-feature something=1
