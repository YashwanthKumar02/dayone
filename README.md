# Day One

Understand a project you just joined, in any language, without leaving VS Code.

- **Flow:** starts where control starts (the main file) and shows what gets invoked from there, and under which condition.
  Pick a use case to see only the calls it makes.
- **This line:** click any line of code to see what it does, which use cases run it, and how control gets there.
- **Use cases:** step through real scenarios. Each step opens the file and highlights the line.
- **Today:** a plan from hour 1 to end of day, with questions to check yourself.
- **Reference:** how to run it, the main parts, where to make common changes, surprises, and vocabulary.
- **Ask:** ask anything about the project, or select code, right-click and choose *Explain This Line or Selection*.

## Start

1. Install [Claude Code](https://claude.com/claude-code) and run `claude` once in a terminal to sign in.
2. Download the `.vsix` from the [latest release](https://github.com/YashwanthKumar02/dayone/releases/latest). In VS Code, open the Extensions view, then **...** > **Install from VSIX**.
3. Open your project folder, click the Day One icon in the activity bar, and choose **Write the guide**. It takes several minutes.
4. Click any line.

## Good to know

- Code Claude reads is sent to Anthropic and uses your own Claude plan. Check your company allows that.
- Each new line you click takes a few seconds and a very small amount of your plan. Answers are kept until the file changes.
- To stop explanations on click, collapse **This line** or switch to another sidebar.
- Claude gets read-only tools, limited to the project folder. Common secret files (`.env`, `*.pem`, `*.key`) are never sent.
- Explanations can be wrong. The guide is stored by VS Code, never in your project.
- In a workspace with several folders, only the first is covered.

## Develop

Press F5 in VS Code to try changes. `npm test` runs the tests. To build the installable `.vsix`:

    npx @vscode/vsce@3 package --no-dependencies
