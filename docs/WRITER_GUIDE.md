# Story Graph: a guide for writers

Story Graph is where you write the chat stories for the game. Each part of a conversation is a **scene**, shown as a card. Inside a card you write the **messages** the characters send and the **replies** the player can tap. Replies lead to other scenes, and the arrows between the cards show how the story branches.

You never need to write code. What you make is saved as ordinary files that the developer puts straight into the game.

Open the app at **https://geobalas.github.io/AesopStories/** in **Chrome** or **Edge**. Other browsers work too, but only Chrome and Edge can save straight into your story folder (see [Other browsers](#other-browsers)).

---

## 1. Opening a story

![The start page](guide/start.png)

- **New story…** asks for the story's title and the first character's name, then for an **empty folder** to keep it in. The app fills the folder with the four story files, including a first intro screen for you to rewrite.
- **Open story folder…** opens a story you or the developer already have. Pick the folder that holds `story.ink`.
- Next time, the start page offers **Continue "your story"**. Your other stories are listed below it, with **Show all**, **Rename** and **Forget**. Forget only takes a story off the list; it doesn't delete anything.

The first time you open a folder, Chrome asks for permission to edit it. Say yes: that is how the app saves your work into the folder.

## 2. Finding your way around

![A whole story](guide/overview.png)

- **Cards** are scenes. Each character has a coloured band (a "lane"). The card where a character's conversation starts says "starts here".
- **Drag the background** to move around, **scroll** (or pinch) to zoom, and press **F** to see the whole story again. The **+ / − / ⛶** buttons in the corner do the same.
- **Cmd+F** (Ctrl+F on Windows) finds words in messages, replies, scene names and tags. Press Enter to go to the next match.
- The **Story** sidebar on the left lists your characters, endings and story facts. The **Inspector** on the right shows the details of whatever you click.
- **Problems** at the bottom lists anything the game would trip over, such as a reply that goes to a missing scene. Click a problem to jump to it. Many have a one-click fix. Problems never stop you from saving.

## 3. Writing messages

![A message and its details](guide/message.png)

- **Double-click a message** (or select it and press Enter) to change its text. Press **Enter** at the end to start a new message below it, from the same character.
- The **+** that appears between items when you hover adds things there: a message, a wait, a reply, a condition, and more.
- In the Inspector, **From** is who sends the message. **Delete** removes it, and **Move up** / **Move down** (or Alt+↑ / Alt+↓) reorder it.
- Changed your mind? **Undo** (Cmd+Z) and **Redo** (Shift+Cmd+Z) are at the top.

## 4. Replies and scenes

![Replies leading to other scenes](guide/replies.png)

- **Replies** are the blue bubbles: the options the player taps. Add one with **+ → Reply**, or select something and press **R**.
- **Goes to** (in the Inspector) picks the scene a reply leads to. You can also **drag from a reply to an empty spot** on the canvas to make a new scene, already connected.
- A reply can also have its own messages, shown before the story moves on.
- **Disappears after use** means the player can only pick that reply once. Untick it for replies that should always be available.
- **New scene**: press **N**. Scene names use letters, numbers and underscores, like `roof_escape`.
- A scene's **⋯** menu can rename, duplicate or delete it. Renaming updates every reply that leads there.

![The + menu](guide/add-menu.png)

## 5. Waits and "busy"

![A message after which Anna is busy](guide/waits.png)

Select a message and look at the Inspector:

- **Wait before** is a pause before the message arrives. **Typing time** shows the "typing…" dots for a while.
- **After this message** is what happens once the message has arrived: the character can be **busy for a while** (say 15 minutes), **busy until freed**, or **go offline**. The reason is only a note for you; the player never sees it.
- **Also** adds more: unlock another contact, free a busy contact, or a character's death.

Busy, free, unlock and death always happen **after the message they're attached to**. So add them on the message they should follow: the **+** below that message puts them there.

## 6. Conditions and story facts

![A scene that reads differently the second time](guide/conditions.png)

**Story facts** are things the story remembers, like "has the keys" or "where did she hide". Add them in the sidebar under **Story facts**.

- **Set story fact** (from the **+** menu) changes a fact at that point, for example "has_keys becomes true". Number facts can also be increased or decreased.
- **Shown only if** on a reply hides it unless the facts match, for example "only if weapon is none".
- **Add condition** on messages shows them only in some situations. Each case gets a tab on the card ("if has_keys" / "otherwise"). "**1st visit / later**" tabs let a scene read differently when the player comes back.

## 7. Characters

![Characters, endings and story facts](guide/sidebar.png)

- Add a character under **Characters** with their name. Click one to change their colour, their start scene, or whether they're unlocked from the beginning.
- Every message needs a sender. A character who isn't unlocked at the beginning needs an **Unlock** somewhere, or the player never meets them. Problems will remind you.

## 8. Endings

- Add an ending under **Endings**: a title and the text the player sees when the story ends that way.
- To end the story, use **+ → Ending…** at the end of a scene or reply, or choose **Ends: …** under **Goes to** on a reply.

## 9. Writing the intro

![The intro in the sidebar, and playing it](guide/intro.png)

Before the chat opens, the game shows a few lines of text, one full screen at a time. The player taps to go to the next one. That's the **intro**, and you write it under **Intro** in the sidebar.

- **The game needs at least one intro screen.** Without one it won't start, so Problems will remind you until there is one.
- Click a screen to change its text. Press Enter (or click somewhere else) when you're done. Each screen is one paragraph, so there are no line breaks.
- **+ Add screen** adds one at the end; the small **+** between two screens adds one there. Drag a screen to move it, or click it and press Alt+↑ / Alt+↓. The **⋯** menu can also move or delete it.
- **▶ Preview** plays the intro the way the player sees it.
- The intro is separate from the conversations: it can't wait for, or change, anything in the story. In the game, the first messages already start arriving while the player is reading the intro.
- A new story starts with one screen that says "Write the first intro line here." Replace it with your own first line.

## 10. Playing the story

![The story as the player sees it](guide/play.png)

**▶ Play** (or the **P** key) opens the story as a chat, the way the player will read it.

- **Start from** picks where to begin: **the beginning** (the intro first, then the first conversation), a character's start, the selected scene, or any scene. Tick **Skip intro** if you only want the chat; the app remembers it.
- In the intro, click the text (or press Space or →) to go on. The **←** button and the "2 / 4" count are only in the editor; the player can't go back.
- **Story facts at the start** lets you try "what if she already has the keys?" without changing anything.
- **Instant** shows everything at once; **×60** and **Real time** play the waits (with a **Skip** button).
- Tap the replies to play on. Hover a bubble and click **↗** to jump to its scene. The scene being played glows green on the canvas.
- Playing never changes your story.

## 11. Saving and versions

- **Your work saves itself** a moment after each change. The top bar says **Saved**, or what's happening. Cmd+S saves at once.
- **Versions** keeps earlier copies in your browser, even if the tab closes or the computer crashes. **Restore** brings one back (your current text is kept as a version first), and **Compare** shows what changed. **Save version…** gives the current one a name, like "Sent to the developer".

![Versions](guide/versions.png)

- If a story file changes outside the app (say the developer edits it), a banner asks whether to load their version or keep yours. Nothing is lost either way: your copy goes into Versions.

## 12. Handing the story over

There's nothing to export. The four files in your story folder **are** the story:

- `story.ink`: the scenes, messages and replies;
- `characters.json`: the characters;
- `endings.json`: the endings;
- `intro.json`: the intro screens.

Send the developer those four files (or the whole folder). The app adds a short block of comments at the end of `story.ink` to remember where your cards are; the game ignores it.

## Other browsers

In Firefox or Safari, the app can't save into a folder:

- Use **Open files…** and pick the four files.
- Your work is saved **in the browser** ("Saved in this browser"), in Versions.
- Use **Download** at the top to get the files when you want to send them.
- If you open the same files again, the app asks whether to continue the copy you already have or start a new one.

## Keyboard shortcuts

| Keys | What it does |
|---|---|
| Cmd/Ctrl+S | Save now |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | Undo, redo |
| Cmd/Ctrl+F | Find |
| Enter | Edit the selected message |
| Esc | Stop editing, or clear the selection |
| Delete or Backspace | Delete the selected item (Undo brings it back) |
| Alt+↑ / Alt+↓ | Move the selected item up or down |
| M / R / W | Add a message / reply / wait after the selection |
| N | New scene |
| P | Open or close Play |
| F | Show the whole story |

## If something goes wrong

If the app shows "Something went wrong. Your work is saved in Versions.", click **Try again**. If it keeps happening, click **Copy details** and send what it copies to the developer.
