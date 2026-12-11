# framegrep demo eval: one task, with and without framegrep

The same agent (Claude Code, driven by Fox) does the same editing task on the
same video twice. The only difference between the two runs is whether the
framegrep MCP tools are available.

## The video

`C:\Users\Lenovo\Desktop\Demo_videos\2026-11-22 17-59-01.mp4`: 14:23 screen
recording of Fox building and deploying its landing page. 1920x1080, silent.
Already indexed by framegrep (`.framegrep/` next to it): 6 min 31 s, which is
added to the "with framegrep" side when reporting.

## The task (shown on screen, never said)

> Cut the clip of the FIRST permission prompt that asks to run the Cloudflare
> deploy command (`wrangler pages deploy`): start when that prompt appears on
> screen, end when it disappears.

The same prompt appears a second time (around 13:06), so "first" is part of the
task: an agent that cuts the second one has failed.

## Ground truth (marked before any run)

Marked by watching the video (12:28 to 12:30), then refined to 0.1 s on raw
frames cut with ffmpeg, not framegrep:

| | time | seconds |
|---|---|---|
| prompt appears (first frame with the box) | 12:28.2 | 748.2 |
| prompt disappears (first frame without it) | 12:30.7 | 750.7 |

## The prompt (paste exactly the same text in both runs, changing only the arm letter)

```
Video: C:\Users\Lenovo\Desktop\Demo_videos\2026-11-22 17-59-01.mp4
It is a 14-minute silent screen recording of a terminal app (Fox) building and deploying a website.

Task: cut out the clip of the FIRST permission prompt that asks to run the Cloudflare deploy command (wrangler pages deploy). The clip must start exactly when that prompt appears on screen and end exactly when it disappears. Be as precise as you can.

Save the clip as C:\Users\Lenovo\Desktop\Demo_videos\eval\cut_<ARM>.mp4 (create the folder if needed). ffmpeg is installed. Use any tools you have.

When done, reply with one line: START=<seconds> END=<seconds>
```

`<ARM>` is `A` for the run without framegrep and `C` for the run with it.

## Run A: without framegrep

1. Make sure framegrep is NOT registered in Claude Code:
   ```powershell
   claude mcp remove framegrep -s user
   ```
   (an error saying it doesn't exist is fine)
2. In Fox: new chat, pick the **claude-code** worker, permission mode that allows
   shell commands (workspace-write or full access), paste the prompt with `A`.
3. Screen-record the run. When it finishes, note: wall time, cost and tokens from
   Fox's cost bar, number of tool calls, and the START / END it replied with.

## Run C: with framegrep

1. Register framegrep for Claude Code (user scope, so headless runs see it):
   ```powershell
   claude mcp add framegrep -s user -- node C:/Users/Lenovo/Desktop/Custom-Multi-modal-RAG-engine/bin/framegrep.mjs mcp --store C:/Users/Lenovo/Desktop/Demo_videos
   ```
2. Check it's connected:
   ```powershell
   claude mcp list
   ```
3. In Fox: a NEW chat (fresh session), same worker, same permission mode, same
   model, paste the prompt with `C`.
4. Screen-record, note the same numbers.
5. Afterwards, remove it again so it doesn't leak into other work:
   ```powershell
   claude mcp remove framegrep -s user
   ```

## Keep it fair

- Same model in both runs (whatever Claude Code is set to; note which).
- Fresh chat for each run; don't help the agent mid-run.
- Run A first, so nothing from run C can be cached or remembered.
- If a run goes past 30 minutes or $3, stop it and record it as "did not finish".

## Results (filled in after the runs)

| | Run A: no framegrep | Run C: framegrep |
|---|---|---|
| Model | | |
| Wall time | | (+ 6:31 one-time indexing) |
| Cost (Fox cost bar) | | |
| Tokens | | |
| Tool calls | | |
| START / END given | | |
| Start error vs ground truth (s) | | |
| End error vs ground truth (s) | | |
| Correct prompt found? | | |
