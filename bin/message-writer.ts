import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { Configuration, OpenAIApi } from 'openai';

interface CliOptions {
  includeUnstaged: boolean;
  contextLines: number;
  instructions?: string;
  model: string;
  temperature: number;
  printPrompt: boolean;
}

const DEFAULT_MODEL = 'code-davinci-002';
const MAX_DIFF_CHARS = 12_000;

function help(): string {
  return `Usage: message-writer [options]\n\n` +
    `Options:\n` +
    `  --include-unstaged        Include unstaged changes\n` +
    `  --context-lines <n>       Number of unified diff context lines (default 3)\n` +
    `  --instructions <text>     Extra instructions for Codex\n` +
    `  --model <name>            Codex model (default ${DEFAULT_MODEL})\n` +
    `  --temperature <value>     Sampling temperature (default 0.2)\n` +
    `  --print-prompt            Print prompt before sending\n` +
    `  help, -h, --help          Show this message`;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    includeUnstaged: false,
    contextLines: 3,
    model: DEFAULT_MODEL,
    temperature: 0.2,
    printPrompt: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--include-unstaged':
        options.includeUnstaged = true;
        break;
      case '--print-prompt':
        options.printPrompt = true;
        break;
      case '--context-lines': {
        const next = argv[++i];
        if (!next) throw new Error('--context-lines requires a value');
        options.contextLines = Number(next);
        if (Number.isNaN(options.contextLines) || options.contextLines < 0) {
          throw new Error('--context-lines must be a non-negative number');
        }
        break;
      }
      case '--instructions': {
        const next = argv[++i];
        if (!next) throw new Error('--instructions requires a value');
        options.instructions = next;
        break;
      }
      case '--model': {
        const next = argv[++i];
        if (!next) throw new Error('--model requires a value');
        options.model = next;
        break;
      }
      case '--temperature': {
        const next = argv[++i];
        if (!next) throw new Error('--temperature requires a value');
        options.temperature = Number(next);
        if (Number.isNaN(options.temperature) || options.temperature < 0 || options.temperature > 1) {
          throw new Error('--temperature must be between 0 and 1');
        }
        break;
      }
      case 'help':
      case '-h':
      case '--help':
        console.log(help());
        process.exit(0);
        break;
      default:
        if (arg.startsWith('--instructions=')) {
          options.instructions = arg.slice('--instructions='.length);
        } else if (arg.startsWith('--model=')) {
          options.model = arg.slice('--model='.length);
        } else if (arg.startsWith('--temperature=')) {
          const val = Number(arg.slice('--temperature='.length));
          if (Number.isNaN(val)) {
            throw new Error('--temperature requires a numeric value');
          }
          options.temperature = val;
        } else if (arg.startsWith('--context-lines=')) {
          const val = Number(arg.slice('--context-lines='.length));
          if (Number.isNaN(val)) {
            throw new Error('--context-lines requires a numeric value');
          }
          options.contextLines = val;
        } else {
          throw new Error(`Unknown argument: ${arg}`);
        }
    }
  }

  return options;
}

function runGitCommand(args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch (error) {
    const err = error as { stderr?: Buffer };
    const message = err?.stderr?.toString().trim() || `git ${args.join(' ')} failed`;
    console.error(message);
    process.exit(1);
  }
}

function collectDiff(includeUnstaged: boolean, contextLines: number): string {
  const diffParts: string[] = [];
  const staged = runGitCommand(['diff', '--staged', `-U${contextLines}`]);
  if (staged) {
    diffParts.push(staged);
  }
  if (includeUnstaged) {
    const unstaged = runGitCommand(['diff', `-U${contextLines}`]);
    if (unstaged) {
      diffParts.push('# Unstaged changes', unstaged);
    }
  }
  return diffParts.join('\n\n');
}

function truncateDiff(diff: string, limit = MAX_DIFF_CHARS): string {
  if (diff.length <= limit) return diff;
  const truncated = diff.slice(0, limit);
  return `${truncated}\n\n[Diff truncated to ${limit} chars of ${diff.length} to keep the prompt fast]`;
}

function buildPrompt(diff: string, instructions?: string): string {
  const base = 'You are Codex crafting a precise Git commit message for the provided diff. ' +
    'Return a single subject line (<=72 chars) optionally followed by a blank line and bullets describing key changes. Do not fabricate changes.';
  const extra = instructions ? `\n\nAdditional context: ${instructions}` : '';
  return `${base}${extra}\n\nDiff:\n${diff}\n\nCommit message:`;
}

async function requestCommitMessage(prompt: string, model: string, temperature: number): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('OPENAI_API_KEY is not set');
    process.exit(2);
  }
  const configuration = new Configuration({ apiKey });
  const client = new OpenAIApi(configuration);
  const response = await client.createCompletion({
    model,
    prompt,
    temperature,
    max_tokens: 180,
    n: 1,
  });
  const choice = response.data.choices?.[0]?.text;
  if (!choice) {
    console.error('Codex returned no completion');
    process.exit(3);
  }
  return choice.trim();
}

async function main() {
  let options: CliOptions;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    console.log();
    console.log(help());
    process.exit(1);
    return;
  }

  const diff = collectDiff(options.includeUnstaged, options.contextLines);
  if (!diff) {
    console.error('No staged changes. Stage files or add --include-unstaged.');
    process.exit(1);
  }

  const truncatedDiff = truncateDiff(diff);
  const prompt = buildPrompt(truncatedDiff, options.instructions);

  if (options.printPrompt) {
    console.log(prompt);
    console.error('\n---');
  }

  const message = await requestCommitMessage(prompt, options.model, options.temperature);
  console.log(message);
}

main().catch((error) => {
  console.error('Unexpected error:', error instanceof Error ? error.message : error);
  process.exit(1);
});
