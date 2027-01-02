# Day One: developer onboarding for any codebase

Joined a project today? Play it first: see in pictures why it exists, send an example through the real code, and break things to
see what happens. Then look anything up with a code tour from the main file, line by line explanations and architecture
diagrams, and finish a first task. In any language, without leaving VS Code.

**[Play the Kubernetes scheduler in your browser](https://yashwanthkumar02.github.io/dayone/)**. Nothing to install.

![Play on the Kubernetes scheduler: pictures of why it exists, then a pod travels through the real code, and one part is broken to see what happens](docs/demo.gif)

An AI can explain code, but a newcomer can't tell when it is wrong. So Day One shows where each claim comes from, keeps written
reasons apart from guesses, and lets a senior check the result once for everyone who joins later.

## What you get

**Without any AI, from your files and git history**

- **Map:** a diagram of the project you can click through. Open a folder to see what is inside it and which part uses which, down to
  one file and what uses it. With a guide, it also draws the path of a use case.
- **History:** who to ask about each folder, the files that change most, the files that change together, and the reasons people
  wrote in commit messages.
- **Last changed:** click a line to see the commit that last changed it, and what its author said.

**With an AI you choose**: Claude Code, a model in your editor such as Copilot's, or a server of your own

- **Play:** a walkthrough you operate instead of read, made for your project in five parts:
  1. *Meet it:* why it exists, who it helps, what it can't do yet, in a few pictures. Each one links to the document it is based
     on, or says that it is the AI's own reading.
  2. *Run it:* send a parcel of example data along the real path, one short sentence per step, with the line of code beside it.
     Now and then you choose where it goes next.
  3. *Break it:* unplug a part or send something wrong. Guess what happens, then watch.
  4. *Rebuild it:* put the steps in order from memory.
  5. *Change it:* one small, safe change to the code you have just seen.
- **Flow:** starts at the main file and shows what gets invoked from there, and under which condition. Pick a use case to see
  only its calls.
- **This line:** what a line does, which use cases run it, and how control gets there.
- **A guide for one folder:** in a large project, choose the folder you will work on. The guide goes deep there, and covers the rest
  only where it touches that folder. Right-click a folder, or click the name after "Guide for".
- **Use cases, Overview, Ask:** every use case step by step through the code, a plan for the first day, how to run the project, and
  answers to your questions.
- **Task:** paste the task you were given. It shows where to start, what to be careful with and when it is done. You write the
  code, and it then checks your change against that finish line. It reads your change but does not run it.
- **Reports:** six deeper views, each written by a skill.

| Report | Answers |
| --- | --- |
| How it is built | What are the parts, and how do they talk? With a diagram. |
| Why it is this way | Which decisions shaped it, what else was possible, and was the reason ever written down? |
| What could be better | What does it cost today, what is the fix, and when should it be left alone? |
| What happens when it breaks | What does the user see, and how would you notice? With a diagram. |
| Where the data goes | What is stored, what leaves, and who can see it? With a diagram. |
| Good first tasks | What can a newcomer finish this week, and how do they know it is done? |

**When you are stuck:** ask the team. Day One finds who has worked on that code most, and writes the message for you to send. Their
answer is saved next to the code, so the next person finds it, and the AI uses it too.

Save a report as a PDF and its diagram as PNG or SVG. Saved files are listed in the Reports tab.

## How far to trust a report

Every point says how it is known: **Written down**, **Seen in the code** or **The AI's judgement**. Day One looks up each quoted
source in your files and commits, and marks any that is not there. That proves the quote is real. It does not prove the
conclusion is right, so a person can confirm a point, mark it wrong, or answer what nobody wrote down.

## Start

1. Install Day One from the Extensions view. **History** works straight away in any git project.
2. For the rest, run **Day One: Choose the AI** from the Command Palette:
   - **Claude Code** (used unless you change it): install [Claude Code](https://claude.com/claude-code) and run `claude` once to sign in.
   - **A model in your editor:** sign in to Copilot, or to another extension that offers models, and pick one from the list.
   - **A server:** Ollama, LM Studio, or a company gateway that speaks the OpenAI chat format. The model must be able to use tools.
3. Open your project, click the Day One icon in the activity bar, and choose **Write the guide**. You see how big the project is
   first. Writing takes several minutes, in five parts, and you can read each part when it is done. Stop whenever you like: **Carry
   on** continues from there, also after a restart.
4. Press **Start** in the **Play** tab. Everything else is under **Look it up**.
5. When code behind the guide changes, those entries are marked. **Update them** rewrites only what is no longer true.

## For a team

1. A senior writes the guide and the reports, checks them, and answers the open questions.
2. In **Reports**, choose **Share with the team**. This puts them in a `.dayone` folder in the project. Commit it.
3. New joiners open the project and read everything there **without an AI, an account or any cost**. Only explaining new lines,
   asking the AI, planning or checking a task, and writing reports need one.
4. When someone asks the team, commit `.dayone`. The person to ask is told when they next open the project. Nothing is sent by itself.

**Keep it correct.** In **Reports**, choose **Add the check**. On each pull request, GitHub then warns when the change removes code that the
guide points at, and lists the code it explains that now does something different. It uses no AI. To block the merge instead
of warning, add `with: { fail: true }` under the last line.

What people wrote is kept when a report is written again. To add a report of your own, such as your release process, put a
skill in `.dayone/skills/<name>/SKILL.md`.

## Privacy and cost

- History never leaves your computer.
- The other parts send the AI you choose the code it reads, your questions and tasks, the team's answers, and the text of some
  commit messages without author names. With a local server, nothing leaves your computer. Check that your company allows your choice.
- Files named `.env*`, `*.pem` and `*.key` are not sent. Other files and commit messages are not searched for secrets.
- The AI can only read files in the project. It can't change anything or run commands. A project can't change which AI you use.
- Claude Code runs with whatever account it uses. For company use, an API key or your cloud provider is the safer choice: set it
  up in the environment that VS Code starts from. Your Claude Code settings files are not read.
- Each guide or report takes minutes and a noticeable amount of your plan. To stop explanations on click, collapse **This line**.

## Limits

- The map reads import lines in JavaScript, TypeScript, Python, Go, Java, Kotlin, Scala, C, C++, Rust, Ruby, PHP and Dart. Calls made by
  a framework, by text or over a network are not drawn. Other languages get boxes without arrows.
- A changed entry is noticed when the code it points at changes, or a plain value in the same file that this code uses. A change in
  another function that it calls is not noticed. Guides from before 0.4.0 only notice code that is gone, until you write them again.
- Tested on Windows. Mac and Linux are untested.
- Tested with Claude. Copilot and server models were tested only with stand-ins, and small models may write a poor guide or none.
- Play comes from reading the code, not from running it. Every step's line of code is looked up, but what the AI says about it, and how a
  break ends, can be wrong. It covers one use case. Guides from before 0.4.0 have none until you choose **Make the walkthrough**.
- Nobody has measured yet how much time it saves. [trial/](https://github.com/YashwanthKumar02/dayone/tree/main/trial) has everything to measure it with your own new joiners.
- PDFs need Edge or Chrome on the computer. Without one, you get a web page to print.
- Only the first folder of a workspace, and the last 3,000 commits, are covered. Pull request discussions are not read.

## The skills in Claude Code

The six skills also work on their own in Claude Code, without the source checks:

    /plugin install day-one --marketplace YashwanthKumar02/dayone

## Develop

Press F5 in VS Code to try changes. `npm test` runs the tests. To build the installable `.vsix`:

    npx @vscode/vsce@3 package --no-dependencies

Branch from `develop` and open pull requests into it. The tests must pass on Linux and Windows before merging. Releases go from `develop` to a `release-x.x.x` branch, then to `main`, where they are tagged.

Day One is not made or endorsed by Anthropic, GitHub or Microsoft.
