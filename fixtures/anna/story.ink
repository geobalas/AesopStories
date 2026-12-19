// Anna — supermarket chapter (demo story)
// Single character: anna. All waits use timed # busy tags.

VAR has_keys = false
VAR searched_body = false
VAR body_location = "main"
VAR weapon = "none"
VAR has_backpack = false
VAR scouted_roof = false
VAR barricade_spot = "none"
VAR post_barricade = false

-> start

=== start ===
Hello? # from:anna
Is anyone there? # from:anna
Please. I've been messaging everyone in my contacts for an hour. # from:anna
* [I'm here. Are you okay?]
    Oh thank god. # from:anna
    Sorry. I'm shaking. You're the first person who's answered. # from:anna
    I'm Anna. # from:anna
* [Who is this?]
    Sorry. Sorry, I'm shaking. You're the first person who's answered. # from:anna
    It's Anna. We must have swapped numbers at some point, I don't even know. I'm texting everyone. # from:anna
-
I'm stuck in the supermarket on Linden Street. # from:anna
I came in for bread this morning. Just bread. Then people started screaming outside and the manager pulled the shutters down. # from:anna
There were five of us in here. The others ran out the back an hour later. I didn't go. # from:anna
I don't know if that was smart or stupid. # from:anna
* [It was smart. You're alive.]
    Thank you. I needed someone to say that. # from:anna
* [Why didn't you go with them?]
    I froze. I just froze. And then they were gone. # from:anna
-
My brother Tomas is a nurse at the hospital. He sent me a photo of his terrible coffee this morning. # from:anna
That's the last thing I've heard from him. # from:anna
* [I'm sure he's okay.]
    He's tougher than me. He has to be okay. # from:anna
* [Keep trying him.]
    I've called him twenty times. It doesn't even ring anymore. # from:anna
-
There's one more thing. # from:anna
The manager is still here. His name tag says Gary. # from:anna
He got bitten on the arm when he was closing the shutter. He sat down by the checkouts and he just stopped breathing. # from:anna
That was about two hours ago. He hasn't moved since. # from:anna
I keep looking over to check. I can't stop looking. # from:anna
* [Stay away from him for now.]
    I'm not going anywhere near him. Don't worry. # from:anna
* [Is he definitely dead?]
    I think so. He's grey. His eyes are open. I don't want to get closer. # from:anna
-
Okay. # from:anna
I'm really glad you're here. Please don't go anywhere, okay? # from:anna
I need to figure out what to do before it gets dark. # from:anna
-> hub

// ---------------------------------------------------------------
// HUB — options A / B / C / D
// ---------------------------------------------------------------

=== hub ===
{&So what do I do?|What should I do now?|Okay. What next?|Tell me what you think. I trust you.} # from:anna
+ [Stay there. Barricade yourself in, you have food.] -> a_barricade
+ [You can't sleep there. You need to get out.] -> b_escape
+ {body_location == "main" and not searched_body} [Go check on Gary.] -> c_body
+ {body_location == "main" and searched_body} [Go back to Gary. Move him out of sight.] -> c_body
+ {weapon == "none"} [Find something to defend yourself with.] -> d_weapon

// ---------------------------------------------------------------
// (A) BARRICADE
// ---------------------------------------------------------------

=== a_barricade ===
{a_barricade == 1:
    Okay. Yes. That makes sense. # from:anna
    There's enough food in here to last for months. # from:anna
- else:
    Back to the barricade plan then. # from:anna
}
I could push the shelving units against the front doors. Or lock myself in the storage room at the back. # from:anna
+ [Push the shelves against the doors.] -> a_shelving
+ [Go look at the storage room.] -> a_storage
+ [Actually, forget it. You should get out of there.] -> b_escape

=== a_shelving ===
The front is mostly glass, but the shelves are tall. If I tip a few over, they'd cover the doors. # from:anna
It's going to be loud though. And heavy. # from:anna
+ [Do it. Barricade the front.] -> barricade_front
+ [What about the storage room instead?] -> a_storage

=== a_storage ===
{a_storage == 1:
    Okay. Let me go look. Don't go anywhere. # from:anna # busy:anna:checking-storage:4m
    I'm back here. # from:anna
    It's a big concrete room. One metal door, and it locks from the inside. # from:anna
    Pallets of canned food and water. Even a camping stove someone left. # from:anna
    Honestly, it's the first place today where I could breathe. # from:anna
- else:
    The storage room. Concrete walls, metal door, food and water. # from:anna
}
+ [Grab some food and lock yourself in.] -> barricade_storage
+ [Go back to the shelves idea.] -> a_shelving

=== barricade_front ===
~ barricade_spot = "front"
Okay. Wish me luck. # from:anna # busy:anna:barricading-front:15m
Done. # from:anna
My arms are jelly. Three shelf units across the doors, and the cereal aisle on top. # from:anna
Nobody's getting through that quietly. # from:anna
-> after_barricade

=== barricade_storage ===
~ barricade_spot = "storage"
Okay. Give me a bit to drag stuff in. # from:anna # busy:anna:barricading-storage:12m
I'm in. # from:anna
Water, canned peaches, crackers, and a sleeping bag from the camping aisle. The door is locked. # from:anna
It feels like a bunker. A bunker that smells like onions. # from:anna
-> after_barricade

=== after_barricade ===
~ post_barricade = true
{body_location != "main" and weapon != "none":
    -> j_event
}
There's still some daylight left. I don't think I can sleep yet anyway. # from:anna
Is there anything else I should do before I settle down? # from:anna
+ {body_location == "main"} [Deal with Gary first.] -> c_body
+ {weapon == "none"} [Find something to defend yourself with first.] -> d_weapon

// ---------------------------------------------------------------
// (C) THE BODY — (E) move / (F) search
// ---------------------------------------------------------------

=== c_body ===
{c_body == 1:
    Okay. Going over to him. # from:anna
    He's still sitting against the checkout. His hand is on his arm, where he got bitten. # from:anna
    There's a big keyring on his belt. # from:anna
- else:
    I'm back with Gary. He still hasn't moved. # from:anna
}
+ {not searched_body} [Search his pockets.] -> f_search
+ [Move him somewhere out of sight.] -> e_move

=== f_search ===
~ searched_body = true
Don't look at his face, Anna. Don't look at his face. # from:anna # busy:anna:searching-body:10s
Got them. # from:anna
His wallet, a lighter, and the keys. # from:anna
The tags say OFFICE and ROOF CAGE. # from:anna
~ has_keys = true
I'm going to wash my hands for about an hour. # from:anna
{post_barricade: -> j_event}
-> hub

=== e_move ===
I really don't want to touch him. # from:anna
But I can't keep looking at him either. Where do I put him? # from:anna
+ [The loading bay out back.]
    ~ body_location = "loading_bay"
    -> e_moving
+ [The walk-in freezer.]
    ~ body_location = "freezer"
    -> e_moving

=== e_moving ===
Okay. I'll use a pallet trolley. Give me a while. # from:anna # busy:anna:moving-body:5m
{body_location == "loading_bay":
    He's in the loading bay. I left him by the shutter, under a tarp. # from:anna
- else:
    He's in the freezer. I closed the door and leaned a crate against it. # from:anna
}
I said sorry to him. Is that weird? # from:anna
{post_barricade: -> j_event}
-> hub

// ---------------------------------------------------------------
// (D) WEAPON
// ---------------------------------------------------------------

=== d_weapon ===
You're right. I've got nothing. Not even a pen. # from:anna
Where should I look? # from:anna
+ [The kitchenware aisle.] -> d_products
+ [The storage room.] -> d_storage

=== d_products ===
Kitchenware is aisle seven. Give me a few minutes. # from:anna # busy:anna:searching-aisles:5m
Found a meat cleaver. A proper heavy one. # from:anna
I've never held anything that felt so wrong and so right at the same time. # from:anna
~ weapon = "cleaver"
{post_barricade: -> j_event}
-> hub

=== d_storage ===
Going to the back. One second. # from:anna # busy:anna:searching-storage:5m
There was a toolbox under the shelving. I've got a pry bar. # from:anna
It's heavy. Good heavy. # from:anna
~ weapon = "pry_bar"
{post_barricade: -> j_event}
-> hub

// ---------------------------------------------------------------
// (B) ESCAPE
// ---------------------------------------------------------------

=== b_escape ===
{b_escape == 1:
    Okay. Leaving. I don't think I could've slept here anyway. # from:anna
- else:
    Okay. Getting out. # from:anna
}
How though? # from:anna
+ [Go up to the roof and look around first.] -> b_roof
+ {not has_backpack} [Pack some food first. Find a bag.] -> b_backpack
+ [Try the loading bay out back.] -> b_loading

=== b_roof ===
{scouted_roof:
    Going back up. # from:anna # busy:anna:climbing-roof:2m
    Okay, I'm on the roof again. # from:anna
- else:
    There's a hatch above the staff stairs. Going up. # from:anna # busy:anna:climbing-roof:2m
    I'm on the roof. # from:anna
    The wind is so loud up here. The whole town is quiet except for the alarms. # from:anna
    I can see two places that still have lights on. # from:anna
    The school on the hill. There are buses parked in front, and someone painted something on the roof. # from:anna
    And the hospital. A helicopter just landed on it. # from:anna
    Tomas might be in there. # from:anna
    ~ scouted_roof = true
}
{has_keys:
    The ladder cage is here. One of Gary's keys fits it. # from:anna
- else:
    There's a ladder down the back wall, but it's inside a locked cage. # from:anna
}
+ [Come back down.] -> roof_down
+ {has_keys} [Use the keys. Take the ladder down.] -> ladder_choice

=== roof_down ===
Coming down. # from:anna # busy:anna:climbing-down:2m
Okay, I'm inside again. # from:anna
-> hub

=== b_backpack ===
There's a rack of school backpacks by the stationery. Back to school season, ha. # from:anna # busy:anna:packing:5m
Packed. Water, peanut butter, protein bars, batteries, a flashlight, plasters. # from:anna
It's pink and has a unicorn on it. Nobody is ever seeing me with this. # from:anna
~ has_backpack = true
-> hub

=== b_loading ===
Okay. The loading bay. # from:anna
{body_location == "loading_bay":
    -> loading_zombie
}
Going to the shutter. # from:anna # busy:anna:loading-bay:3m
The shutter goes up. The alley is empty. # from:anna
I can see the school from here. It's not far. # from:anna
-> end_school

=== loading_zombie ===
Going to the shutter. # from:anna # busy:anna:loading-bay:3m
Something is moving under the tarp. # from:anna
It's Gary. Gary is getting up. # from:anna
I'm running. Roof. ROOF. # from:anna
-> roof_forced

=== roof_forced ===
I'm up. I'm on the roof. I pulled the hatch shut and I'm sitting on it. # from:anna
{has_keys:
    I have the keys. I can take the ladder. # from:anna
    -> ladder_choice
- else:
    -> end_roof
}

=== ladder_choice ===
{not scouted_roof:
    From up here I can see two places with lights on. The school on the hill, and the hospital. # from:anna
    ~ scouted_roof = true
}
The cage is open. # from:anna
Where do I go? The school or the hospital? # from:anna
+ [The school.] -> end_school
+ [The hospital.] -> end_hospital

// ---------------------------------------------------------------
// (J) ZOMBIES BREAK IN — fires only after barricading
// ---------------------------------------------------------------

=== j_event ===
Okay. I'm going to try to rest a bit. I'll text you when I wake up, okay? # from:anna # busy:anna:resting:20m
I couldn't sleep. # from:anna
Can I tell you something random? # from:anna
I keep opening Tomas's coffee photo. Just looking at it. # from:anna
When we were kids he used to walk me to the school on the hill, even though he was the younger one. He said someone had to. # from:anna
Funny what you think about at times like this. # from:anna
{barricade_spot == "front":
    Anyway. I've got the shelves at the front. # from:anna
- else:
    Anyway. I've got the storage room door. # from:anna
}
If anything happens, there's the roof hatch, and the loading bay out back. # from:anna
{has_keys:
    And Gary's keys. # from:anna
}
Wait. # from:anna
Something just broke. Glass. At the front. # from:anna
{barricade_spot == "front":
    The shelves are moving. Something is pushing the shelves. # from:anna
- else:
    They're inside the store. I can hear them on the other side of the door. # from:anna
}
{body_location == "main":
    And something is moving by the checkouts. Where Gary was. # from:anna
}
{
- weapon == "cleaver":
    I have the cleaver. I don't want to use it. # from:anna
- weapon == "pry_bar":
    I have the pry bar. I don't want to use it. # from:anna
- else:
    I don't even have anything to fight with. # from:anna
}
What do I do?? # from:anna
+ [Get to the roof. Now.] -> j_roof
+ [Loading bay. Get out the back.] -> b_loading

=== j_roof ===
Running. # from:anna # busy:anna:running-to-roof:2m
-> roof_forced

// ---------------------------------------------------------------
// ENDINGS — all "to be continued"
// ---------------------------------------------------------------

=== end_school ===
I'm going. I'll text you when I get there. # from:anna # busy:anna:going-to-school:5m
I made it. # from:anna
The gate was chained, but I climbed it. There are people inside. Real, alive people. # from:anna
They're letting me in. # from:anna
Thank you. I mean it. I wouldn't have left that supermarket without you. # from:anna
Don't disappear on me, okay? # from:anna
# ending:school
-> END

=== end_hospital ===
I'm going. I'll text you when I get there. # from:anna # busy:anna:going-to-hospital:5m
I'm at the hospital. # from:anna
There are soldiers at the entrance. They're checking everyone for bites. # from:anna
I'm going to find Tomas. He has to be here. # from:anna
Thank you for staying with me. Please keep your phone on. # from:anna
# ending:hospital
-> END

=== end_roof ===
The ladder cage is locked. I don't have the keys. # from:anna
Gary had them. Gary still has them. # from:anna
They're banging on the hatch. It's holding. For now. # from:anna
{has_backpack: At least I have the unicorn backpack. Food for a few days. Ha.|I don't have any food up here. Nothing.} # from:anna
Please don't stop texting me. # from:anna
I'm going to figure this out. I am. # from:anna
# ending:roof_trapped
-> END
