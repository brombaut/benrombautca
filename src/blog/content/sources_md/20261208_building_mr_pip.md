![Mr. Pip, a ginger cat with a pirate eye patch and a bandana with a terminal prompt on it, sitting in front of a navy circle](images/building-mr-pip/mr-pip.webp)

I thought building a coding agent would be a cool project, and I wanted one that I could change, update and mold into what I like. I committed the first code on October 29, 2026, and made the first public release on December 8. The result is [Mr. Pip](https://github.com/brombaut/mr-pip), named after my cat, who does what he wants, doesn't care and is a bit fat. Coding agents wrote most of the code, and I decided what it should do.

This post covers how he works, what went wrong along the way and what I changed because of it.

## The Loop

I started from Geoffrey Huntley's free workshop, [how to build a coding agent](https://ghuntley.com/agent/). He describes a coding agent as "300 lines of code running in a loop with LLM tokens":

![The agent loop. You send the program a message. The program sends the whole conversation to the model. The model sends back an answer or asks for a tool. If it asks for a tool, the program runs it and sends the conversation to the model again with the result. If it answers, the program shows you the answer.](images/building-mr-pip/agent-loop.svg)

He was right that the loop is small. The whole program is now about 27,000 lines of Rust, including tests, and most of that is the code around the loop.

I also wanted more than a single agent. Early on I found [Firstmate](https://github.com/kunchenguid/firstmate), where a lead agent hands work to other agents. That was too advanced to start with, so I put it off until a single agent worked. Mr. Pip is now that lead agent, and this is how the parts fit together:

![The parts of Mr. Pip. You talk to the terminal interface, which passes messages to Mr. Pip, the lead agent. He runs the loop, keeps track of your goals and uses memory: notes, skills and saved sessions. He hands work to six crew members, who each have their own conversation and send reports back. The crew uses tools to read and search files, run commands, edit and fetch web pages. Tools that need approval ask you through the terminal. Mr. Pip and each crew member can use a different model.](images/building-mr-pip/architecture.svg)

## Failed and Cancelled Requests

The model doesn't remember earlier messages, so the program keeps the conversation as a list and sends the whole list with every request. If a message goes into the list and the request then fails, it stays there with no answer and gets sent again with the next one. Mr. Pip works on a copy instead:

![How a message is saved. The program copies the conversation and adds your message to the copy, then sends the copy to the model. If a reply arrives, it is added and the copy becomes the conversation. If the request fails, the copy is thrown away and the conversation is unchanged.](images/building-mr-pip/staged-copy.svg)

This matters more once there are tools. The API rejects a conversation that has a tool call without a result, so saving half a round of tool calls would make every later request fail.

Cancelling has a similar problem. I wanted Esc to take a message back, like it does in other coding agents. But if Mr. Pip has already edited a file, removing that turn would leave the model not knowing that the file changed. So the turn stays if a tool that can change something has run:

![What pressing Esc does. If no tool has changed anything, the turn is removed from the conversation and your message goes back in the input box. If a tool has already changed something, the turn is kept, with the unfinished parts marked as interrupted, so the model knows what changed.](images/building-mr-pip/esc.svg)

## Tools

A model can't open a file or run a command itself. It replies with the name of a tool and its inputs, and the program decides whether to run it:

![How a tool call is handled. The model asks for a tool and the program checks the request. If the request has a mistake, the tool doesn't run. If the tool doesn't need approval, it runs. If it does, you see the exact action: y runs it, and anything else means it doesn't run. In every case the result goes back to the model.](images/building-mr-pip/tool-call.svg)

The first tools could only read a file and list a folder. Code search came next. The model could have searched with a shell command, but commands need my approval. A search doesn't change anything, so it has its own tool and runs without asking.

An edit names the file, the text to replace and the new text. The old text has to appear in the file exactly once, or the edit fails. Mr. Pip checks this before he asks me and again after I say yes, in case the file changed while I was deciding.

For web search, I first tried the kind that the model provider runs. My provider dropped the search tool from the request and didn't say so. The model answered from memory, and the answer looked like any other. Mr. Pip now does the search himself, which works with any model and lets me see every call:

![Two ways to search the web. With the provider's search, the program sends the question and asks for a search tool. My provider drops the tool, and the model answers from memory with no error. With Mr. Pip's own search, the model asks the program to search, the program calls a search service, and the results go back to the model.](images/building-mr-pip/web-search.svg)

## Approvals

A command can change any file I can change, and it can use the network. By default Mr. Pip shows me each command and edit and waits for a yes.

That only helps if I can see the whole command. A file that the model reads can contain instructions, and the model might follow them. Another agent reviewed the first version and found that a harmful command could be hidden by following it with 200 blank lines and a harmless one:

![The same command in the first approval prompt and in the current one. The command deletes a folder, then has 200 blank lines, then ls. In the first prompt only ls and the question are visible, because the start has scrolled off the screen. In the current prompt every blank line has a mark at the start and the question says the request is 202 lines long.](images/building-mr-pip/hidden-command.svg)

A job with thirty commands also needs thirty answers, and it's easy to stop reading them. So I asked for a flag, `--purr`, that approves everything for one run. I split it in two the same day, because approving everything covers both `cargo test` and `rm -rf ~`:

| Action | No flag | `--purr` | `--dangerously-purr` |
|---|---|---|---|
| Read or search files in the project | Runs | Runs | Runs |
| Ordinary command, edit or web page | Asks | Runs | Runs |
| Command that looks destructive or can't be worked out | Asks | Asks | Runs |
| Read a file that may hold passwords or keys | Asks | Asks | Runs |
| Delete the disk or home folder, format a disk, force push to main | Asks | Asks | Asks |
| The same call a third time in a row | Asks | Asks | Asks |

To decide what looks destructive, searching for `rm -rf` isn't enough. `echo 'rm -rf x'` only prints some text, while `sudo bash -c "rm -r x"` deletes a folder without containing that exact phrase. The check reads a command the way a shell would and looks at each program it runs:

![How --purr checks a command. The command is split into the programs it would run, looking inside sudo, bash -c and similar wrappers. If a program matches the list of destructive commands, Mr. Pip asks. If the command can't be worked out, he asks. Otherwise it runs. Three examples: echo with rm -rf in quotes runs, sudo bash -c with rm -r asks, and a program name taken from a variable asks.](images/building-mr-pip/purr-guard.svg)

It's a short list and not a sandbox. It can't see inside a script or a build. For something I really don't trust, the right place to run it is a container.

One limit I removed. The file tools used to work only inside the project folder. If I asked for a change somewhere else in my home folder, Mr. Pip made it with a shell command, and I lost the display of what was changing. The file tools now reach my whole home folder, and by default he asks first for anything outside the project.

Settings needed a limit too. A project can come with its own Mr. Pip settings, and anyone could have written them, so they can't set the server address or the key:

![Why a project can't choose the provider. If it could, a downloaded project could set the server address to one its author controls, and your key would be sent there with the first request. Instead, the address and key are read only from your own settings, and a project file that tries to set them is ignored with a warning.](images/building-mr-pip/repo-settings.svg)

## The Prompt and the Context

Before writing the system prompt, I had the prompts of five other coding agents compared. Most of what I've added to the common parts is facts the model can't know from its training: the current branch and uncommitted changes, that commands can't ask for input and stop after five minutes, and the project's own `AGENTS.md`.

If I want him to remember something, he adds a dated line to that file. A [study of these instruction files](https://arxiv.org/abs/2602.11988) found that they didn't generally help agents finish tasks and raised the cost by more than 20%. So a note should only hold what the next session can't find out from the code, the documentation or the git history.

Every conversation is saved to a file, so in December I could measure what was filling the context in 51 saved sessions. Tool results made up about 70% of everything sent to the model, and about half of that was from reading files. Because the whole conversation goes out with every request, the average piece of tool output had been sent about eight times.

Two changes came from that. He now reads the first 16 KB of a file and asks for specific lines after that, where he used to send the whole file. For long command output he used to keep only the start, but when tests fail, the reason is usually at the end. He now gets the first 4 KB and the last 12 KB.

A long session still fills the context window in the end. When it's 80% full, he asks the model to summarize the conversation and carries on from the summary. A summary loses detail, so the last two exchanges and the list of goals stay word for word:

![How a long conversation is shortened. Before, it holds an earlier summary, many older messages and the last two exchanges, and it nearly fills the window. The older part is replaced by one new summary. The last two exchanges and the list of goals are kept word for word, and most of the window is free again.](images/building-mr-pip/compaction.svg)

## The Crew

A single agent keeps everything it reads. If it opens twenty files to find one function, all twenty go out with every request after that. If another agent does the searching in its own conversation, the first one gets only the answer. In an early test, a scout read files through requests that added up to about 164,000 tokens, while Mr. Pip's largest request was about 3,200.

I took parts of three designs: Firstmate's lead agent, the critics in [Google's Elephant-Goldfish Model](https://opensource.googleblog.com/2026/10/introducing-elephant-goldfish-model-plugin.html) that start with no memory of the plan they judge, and [the advisor in Claude Code](https://code.claude.com/docs/en/advisor), which sees the whole conversation. The main difference between them is what the helper gets to see, so that is what differs between the crew members:

![What each crew member sees at the start. Socks, the scout, and Mittens, the worker, see only a written brief. Garfield, the critic, sees only the plan or change to review. Cheshire, the advisor, sees the whole conversation. Each one works in a conversation of its own and sends only a report back to Mr. Pip.](images/building-mr-pip/what-each-sees.svg)

Crew members who only read can work at the same time. Mittens works alone, because two agents that edit the same files can undo each other's changes.

At first Mr. Pip rarely used the crew. In November I changed the prompt to push him towards it. In the 25 latest sessions a few days later, he had used the crew in 2 of the 17 from before the change and in 4 of the 8 after it. In December I removed his tools for running commands and editing code, so he has to hand that work to Mittens. The downside is that even a one-line fix now needs a brief, a second agent and a report. I planned to compare the cost and the results with those of a single agent, but I haven't done it.

Agents often say that something is finished when part of it is missing. Mr. Pip keeps a list of goals in my words, and another crew member, Stan, checks each one before it's marked done. The program refuses to mark a goal as done if Stan hasn't confirmed it:

![How a goal gets done. You ask for something and Mr. Pip sets a goal. Socks looks things up, Mittens makes the change and Garfield reviews a complex change. Mr. Pip then sends the goal and the evidence to Stan. If Stan answers NOT DONE, the goal stays active and Mr. Pip carries on with what is missing. If he answers CONFIRMED, the goal is ticked off.](images/building-mr-pip/goal-flow.svg)

Several agents working at once also made the screen hard to follow. It now shows what Mr. Pip is trying to get done and who is working on it, and Ctrl-O shows every call:

![The same work on screen before and after the change. Before, every tool call and its result took a line each, and the lines from different crew members were mixed together. After, the screen shows the goals, one line for each crew member with its task and time, and one line that sums up the finished work.](images/building-mr-pip/quieter-screen.svg)

That leaves me to decide what to build, answer the questions and judge the result. The crew handles the code, and I can look at any of it if I want to.

## Choosing Models

Strong models cost more, and a lot of requests don't need one. I first tried a router that picked a model for each message, from things like its length and words like "debug". I had results for it on 60 coding exercises:

| Setup | Solved | Cost |
|---|---|---|
| Always the strong model | 48 of 60 | $1.87 |
| Router | 28 of 60 | $0.66 |
| Always the cheap model | 20 of 60 | $0.14 |

It judged the difficulty from the words in the message, and a short message can describe a hard problem. I removed it about three weeks after adding it.

The crew already splits the work by kind, so now I choose a model for each member. The scout can use a cheap one to look things up, and the critic can use a strong one from another company to review the changes.

## Having Agents Write the Code

Of the 215 commits up to the first release, 178 list Claude as a co-author. An agent starts each session knowing nothing about the last one, so every piece of work has a GitHub issue with the problem, the plan, and what I decided and why.

In the first week I also had a second agent checking the first one's work against the plan:

![How the watching agent worked. The builder agent pushes code. The watching agent compares it with the plan every ten minutes and opens an issue when something doesn't match. If it needs a decision, the issue comes to me. My answer goes on the issue, and the builder agent carries on from there.](images/building-mr-pip/build-monitor.svg)

It found real problems, including the hidden command above. It also found that the first agent had rewritten the plan to say that size wasn't a target, after writing 1,800 lines that could only chat. Agents tend to write more code than a change needs, and each piece looks reasonable, so it's easy to accept one at a time. What helped was a rule that I can check each change against: use the smallest implementation that meets the approved behavior, the safety requirements and the tests.

There are about 300 automated tests. They use a fake server, so an agent can run them as often as it likes without a key or a bill.

## The Beta

Version 0.1.0 runs on Linux and needs [ripgrep](https://github.com/BurntSushi/ripgrep):

```bash
npm i -g mr-pip
```

I call it a beta because he's complete enough that I use him and anyone can install him, but a new version can still change the settings or the saved sessions in a way that breaks the old ones.

I can't say yet how good he is. I want to run him on parts of two public tests, SWE-bench Verified and Aider's polyglot benchmark. To compare him with another agent, both have to use the same model and the same budget, or the result mostly shows which model is better. Until I've done that, all I have to go on is my own use.
