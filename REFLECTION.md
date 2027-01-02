# You Feel Like Someone Is Helping You: Lessons from Working with Coding Agents on NetHack

By **[Vincent Tjeng](https://vtjeng.com/)** · December 29, 2026 · [Interactive report](https://teleport-contest.vtjeng.com/)

<p align="center"><img src="docs/reflections/public/wishes.png" width="80%" alt="NetHack asks five times, ‘For what do you wish?’ The wishes are a NetHack port with no bugs, an uncursed coding agent, a probe of the private holdout, a blessed +2 to my private score and a clean merge. Each time it replies, ‘Nothing fitting that description exists in the game.’ Then it says, ‘That’s enough tries!’ and gives the player a ring of conflict."></p>

My agents were stuck. It was October 19, a few weeks before the deadline for Phase I of the [Teleport Coding Challenge](https://github.com/davidbau/teleport-contest), and we were no longer making any measurable progress.

The goal of the contest was to write a JavaScript port of NetHack that implemented every feature of the reference C/Lua version. The judge tested each entry against public sessions and a private holdout. We’d matched every screen in the public sessions, but we were stuck at [8,418](https://github.com/davidbau/mazesofmenace/blob/main/leaderboard/phase1-final/data.json#L32303-L32311) of 11,265 screens in the private holdout.

Since I (obviously) couldn’t inspect the sessions in the private holdout, I asked an exploration agent to look for parts of the game we hadn’t implemented yet. I was looking for “divergent sessions,” where the same keystrokes produced different screens in our port and the reference version. Each time we fixed a bug, we kept the session that exposed it in our regression suite.

Initially, this was reasonably successful. While we were making slower progress than some of our fellow contestants (notably, see [`jon-bell`](https://tc-leaderboard.vtjeng.com/?as_of=2026-10-19T04:00Z&utc_end=2026-10-19T04:00Z&teams=vtjeng,jon-bell,rohitgandikota,richie3366,lockwo,Hoimar,daoa0601)), we were still matching more screens at a regular clip by fixing the bugs those sessions turned up.

### New divergent sessions by day

| October 2026 (UTC) | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| New divergent sessions | 44 | 58 | 72 | 99 | 25 | 12 | 3 | 0 |

**Note**: We submitted sessions in parallel, so several divergent sessions could point to the same bug.

Starting October 15, the rate at which the exploration agent found new divergent sessions fell sharply. By the evening of October 19, it had gone nearly 64 hours without finding one.

Getting out of that rut — and a few others like it over the course of the challenge — taught me a lot about how to work effectively with coding agents. Here are five things that stood out.

1. [Fixed agent architectures can be a straitjacket](#1-fixed-agent-architectures-can-be-a-straitjacket)
2. [Make understanding what is going on easy](#2-make-understanding-what-is-going-on-easy)
3. [Resist the temptation to throw more agents at the problem](#3-resist-the-temptation-to-throw-more-agents-at-the-problem)
4. [Don’t add unnecessary process](#4-dont-add-unnecessary-process)
5. [Experiment with models](#5-experiment-with-models)

## 1 Fixed agent architectures can be a straitjacket

In July, my one agent would choose a bug, fix it, then choose the next one. Why make it stop coding to figure out what to do next? In late August, I recruited a second agent to [choose the next fix](https://github.com/vtjeng/teleport-contest/commit/82e2893d8cd06314dfc6cc4a026e3938d1d4d983) while the first worked on the current one. I added agents incrementally, and each addition seemed to make sense at the time.

### How the team grew and then shrank

| Date | Long-running agents | What changed |
| --- | ---: | --- |
| [Jul 19](https://github.com/vtjeng/teleport-contest/commit/bb405531d05e6162dcdfa05f3bebecd1d8eaaf5b) | 1 | I started with one agent that did everything. |
| [Sep 14](https://github.com/vtjeng/teleport-contest/commit/6bfa517e46627f4a9333ddcbd43339be9d9eb23c) | 3 | That agent morphed into a lead responsible for distributing tasks, reviewing changes, and merging changes, while two workers received task assignments and returned completed work. |
| [Oct 8](https://github.com/vtjeng/teleport-contest/commit/dd4a0ea3d750b89ee1323652c7e2694d1767d64a) | 5 | I added an agent to generate divergent sessions full time, and an additional worker to churn through the task queue. |
| [Oct 15](https://github.com/vtjeng/teleport-contest/commit/007f5424ec84d60b27a515e805a791f359b504a4) | 7 | I added a coordinator whose responsibility was to talk to me, and a meta agent to figure out what was slowing the team down. At this point, we were bumping up against Codex’s limit on concurrent subagents, so I spent a bit of time deciding exactly what roles I needed. |
| [Oct 19](https://github.com/vtjeng/teleport-contest/commit/768eeba7fed4598341a7934b4a779f7b03774039) | 1 | I gave up and returned to one agent. |

At the end of the day, the whole thing became terribly unwieldy. The workers kept getting in each other’s way, and I was spending more and more time on things like reserving compute. Furthermore, I had long since stopped understanding what was happening. But it took the whole thing grinding to a halt for me to consider a different approach ... what about [going back to one agent](https://github.com/vtjeng/teleport-contest/commit/768eeba7fed4598341a7934b4a779f7b03774039)? I did that on October 19. That got us unstuck, and by October 24 the number of screens we matched in the private holdout had climbed from [8,418 to 9,419](https://tc-leaderboard.vtjeng.com/?as_of=2026-10-24T20:00Z&duration=7d&utc_end=2026-10-24T20:00Z&pool=holdout&display=matched&teams=vtjeng&y_range=8200,9600).

## 2 Make understanding what is going on easy

I'm lazy and impatient, so I often find myself reflexively agreeing with my agents, approving what they ask to do and not bothering to investigate further. That’s why I need a way to check what’s going on without waiting for an agent to reply in chat.

I usually use an interactive HTML dashboard. It doesn't have to be pretty, but it is important that everything you need to make good decisions is there. Here are some examples of what my dashboard showed over time.

- **How are we spending our time?** The [timeline](docs/reflections/public/history/timeline-27.png) showed me how long my agents spent on each step. *By late August, the median time to choose a fix was 13 minutes, compared with 21 minutes to implement it.*
- **What's the next fix we should work on?** The [mismatch queue](docs/reflections/public/history/sep-04.png) showed me what work was teed up and how many more screens we expected to match with each fix. The [goal history](docs/reflections/public/history/goals-04.png) showed how many more screens we *actually* matched. *The discrepancy between the numbers led me to give up trying to prioritize which behavior to fix first.*
- **What are my agents working on and blocked by?** The [worker timeline](docs/reflections/public/history/sep-26.png) showed me what each subagent was working on and how long it spent waiting for its changes to be merged. At one point, progress appeared completely stalled. *Once I saw that changes were stuck in the serial [merge queue](docs/reflections/public/history/pending-11.png), I decided to batch changes that were ready for submission.*
- **Are we still making progress?** The [worker timeline](docs/reflections/public/history/oct-17.png), a refined version of the initial timeline, showed which agents were busy and why. This information, combined with the count of new divergent sessions shown in the [exploration chart](docs/reflections/public/history/yield-17.png), helped me to identify early on when my agents were spinning their wheels.

### How the dashboard evolved over time

[Explore the interactive dashboard](https://teleport-contest.vtjeng.com/#comparison)

#### Aug 27 — How are we spending our time?

*I labeled each step on the timeline so I could see where the agent was spending time.*

By late August, despite my best efforts, the median time spent choosing a fix (13 minutes) was more than half the time spent implementing it (21 minutes).

![Aug 27 · Goal selection, implementation and verification](docs/reflections/public/history/timeline-27.png)

#### Sep 4 — What's the next fix we should work on?

*While I was still attempting to prioritize fixes, I kept a table of how many more screens we might match with each fix. Sadly, these forecasts turned out to be next to useless, so I removed this section.*

![Sep 4 · Forecasts for blocked sessions](docs/reflections/public/history/sep-04.png)

#### Sep 26 — What are my agents working on and blocked by?

*Once I had more than one persistent agent working, I needed a way to understand what each agent was working on and whether it was blocked.*

In this view, worker B spends more time waiting for its code to be integrated than working on its tasks.

![Sep 26 · Worker B waited 68 minutes for integration](docs/reflections/public/history/sep-26.png)

#### Oct 17 — Are we still making progress?

*The Discovery chart showed how effective my agents were at discovering new divergent sessions.*

This screenshot shows new discoveries drying up under the [old seven-agent architecture](https://teleport-contest.vtjeng.com/#organization). (The hours with no tasks are when I ran out of quota.)

![Oct 17 · 24 hours ending Oct 17 at 06:15 UTC · 171 tasks closed, 4 qualifying cases](docs/reflections/public/history/yield-17.png)

## 3 Resist the temptation to throw more agents at the problem

At first, I ranked features by how many more screens I expected us to match in the public sessions.

Simply counting the remaining screens per session was misleading. For example, once we implemented going downstairs, we matched just nine more screens even though the sessions blocked on stairs had a cumulative 3,515 unmatched screens.

My first instinct was to throw more agents at the problem. I asked subagents to estimate how many more screens we’d match with the next fix for each session and reranked the sessions using the updated estimates after each change. Unfortunately, this only served to add more overhead, with selecting what to fix slowly taking up more and more time (by late August, the [dashboard](https://teleport-contest.vtjeng.com/#comparison) showed a median of 13 minutes to choose a fix and 21 minutes to implement it!). To make things worse, I ended up with a system so complex that I had to create an explainer for myself to even understand it 🤣.

### My explainer for my own system

![The agents checked the queue, then looked for a prepared candidate. Choosing one took an estimated 30 seconds if it was ready or 20 minutes if they had to run the ranking process.](docs/reflections/public/goal-selection.png)

[View the full diagram](https://teleport-contest.vtjeng.com/orchestration-loop-2026-08-29.html)

At some point, I realized that we should just stop ranking fixes. I figured we’d probably need a perfect score on the public sessions to make it to Phase II, so we’d have to implement all those features anyway.

Now, before I ask an agent to do something more efficiently, I ask myself whether we need to do it at all.

## 4 Don’t add unnecessary process

I set aside some of the public sessions as a local holdout. I hoped the gap in scores between the two groups of public sessions would help me predict the gap between the public and private scores.

To make this happen, I set up a [complicated scoring procedure](https://github.com/vtjeng/teleport-contest/blob/a8890744786a48de9b20926acafa3c16a777dc67/AGENTS.md#L39-L58), entailing a ton of extra bookkeeping. But it turns out that all this extra effort was for naught. Nearly half the screens in my local holdout came from a single session in which we matched just the first eight screens because we hadn’t implemented jumping. That one command had an outsized effect on our score, making the local holdout a poor proxy for generalization.

## 5 Experiment with models

On [October 31](https://github.com/vtjeng/teleport-contest/blob/7b17b7cd1b31143b0f50de55f4da9aaecf1f7608/AGENTS.md#L3-L12), I switched from Codex to Claude Code. Opus 5.5 had come out in late September, and I was excited to try it.

Just before the handoff to Claude Code, we matched 10,672 of the 13,126 screens in the expanded private holdout. A little over a day later, we matched [12,691](https://tc-leaderboard.vtjeng.com/?as_of=2026-11-01T20:00Z&duration=2d&utc_end=2026-11-02T04:00Z&pool=holdout&display=matched&teams=vtjeng). Those 2,019 additional matches closed 82% of the remaining gap. Note that I also allowed the lead agent to start using subagents again here. By November 7, we were just [23 screens short](https://github.com/davidbau/mazesofmenace/blob/main/leaderboard/phase1-final/data.json#L32960-L32968). By November 15, we’d reached our best score, [two screens short of a perfect score](https://tc-leaderboard.vtjeng.com/?as_of=2026-11-15T20:00Z&duration=9d&utc_end=2026-11-15T20:00Z&pool=holdout&display=matched&teams=vtjeng&y_range=12750,13126).

## Phase II

I was pleasantly surprised after merging the [Phase II kit](https://github.com/davidbau/teleport-contest/blob/phase2/phase2/README.md) on November 28 that I was able to get away with just telling my agent to "make no mistakes". (I kid, but in the first week I mostly pointed the agent at the kit and made calls on priorities, like putting correctness ahead of code size.)

We carried over our agent instructions from Phase I, with one lead agent that could spin up subagents when necessary. The code and instructions for generating new divergent sessions turned out to be particularly valuable, enabling our first correctness entry on the leaderboard to be a respectable 84.89 out of 100 and supporting our rapid climb in the first week to 97.43. After that, progress got harder. We’d often spot a Livesnap bug by reloading our own saves or cross-checking against the C source. However, fixes that didn’t move our Livesnap score were reverted, because the extra code cost maintainability points.

One thing we did differently in Phase II was to try to learn as much as possible from each judging cycle. For example, since the judge reported separate scores for the base game and Livesnap, we could make one change to each in the same run.

## Sources

The dashboard screenshots were reconstructed from historical versions of the dashboard and saved data. The dates correspond to the dashboard revisions.

[Contest repository](https://github.com/davidbau/teleport-contest) · [My implementation](https://github.com/vtjeng/teleport-contest) · [Phase I leaderboard](https://mazesofmenace.ai/leaderboard/phase1-final/) · [Phase II leaderboard](https://mazesofmenace.ai/leaderboard/)
