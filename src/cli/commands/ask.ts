import type { Interface } from "node:readline/promises";
import { PlaywrightChromeController } from "@/browser/playwright-cdp.ts";
import type { AskChatAgentServices } from "@/capabilities/ask-web-agent.ts";
import { askWebAgent } from "@/capabilities/ask-web-agent.ts";
import { ChatGptProvider } from "@/providers/chatgpt/provider.ts";
import { readSettings } from "@/settings.ts";
import type { CliOptionValues } from "../parse-args.ts";

export async function runAsk(
  flags: CliOptionValues,
  prompt: string | undefined,
  readline: Interface,
): Promise<void> {
  const timeoutMs = readTimeout(flags.timeout);
  const providedPrompt = readProvidedPrompt(prompt);
  const isHeadlessWithoutPrompt = needsTerminal(providedPrompt, flags.asJson);
  if (isHeadlessWithoutPrompt) {
    throw new Error("Interactive ask needs a terminal. Pass a prompt or pipe text into --prompt.");
  }

  const settings = await readSettings(flags);
  const browser = await PlaywrightChromeController.connect(settings);

  try {
    const provider = new ChatGptProvider();
    const askServices: AskChatAgentServices = {
      browser,
      provider,
      repoRoot: settings.repoPath,
    };

    const hasProvidedPrompt = providedPrompt != null;
    if (hasProvidedPrompt) {
      const chatReply = await askWebAgent(askServices, { prompt: providedPrompt, timeoutMs });
      console.log(JSON.stringify(chatReply, null, 2));
      return;
    }

    await runInteractiveAsk(askServices, timeoutMs, readline);
  } finally {
    await browser.disconnect();
  }
}

async function runInteractiveAsk(
  askServices: AskChatAgentServices,
  timeoutMs: number | undefined,
  readline: Interface,
): Promise<void> {
  console.log("ChatGPT is ready. Type /exit to leave.");

  while (true) {
    const promptFromReader = (await readline.question("chatgpt> ")).trim();
    const isExitRequested = isExitPrompt(promptFromReader);
    if (isExitRequested) break;

    const isPromptEmpty = promptFromReader.length == 0;
    if (isPromptEmpty) continue;

    try {
      const chatReply = await askWebAgent(askServices, { prompt: promptFromReader, timeoutMs });
      console.log(`\n${chatReply.reply}\n`);
    } catch (error) {
      console.error({ error: error instanceof Error ? error.message : String(error) });
    }
  }
}

function needsTerminal(prompt: string | undefined, asJson: boolean): boolean {
  const hasPrompt = prompt != null;
  if (hasPrompt) return false;
  return isJsonOutput(asJson);
}

function isJsonOutput(asJson: boolean): boolean {
  if (asJson) return true;
  return process.stdin.isTTY == false;
}

function isExitPrompt(prompt: string): boolean {
  const isExitCommand = prompt == "/exit";
  if (isExitCommand) return true;
  return prompt == "/quit";
}

function readProvidedPrompt(candidate: string | undefined): string | undefined {
  if (candidate == null) return undefined;

  const isEmpty = candidate.length == 0;
  if (isEmpty) return undefined;

  return candidate;
}

function readTimeout(candidate: string | undefined): number | undefined {
  if (candidate == null) return undefined;

  const timeoutMs = Number(candidate);
  const isInteger = Number.isInteger(timeoutMs);
  if (isInteger == false) throw new Error(`Invalid timeout: ${candidate}`);

  const isPositive = timeoutMs > 0;
  if (isPositive == false) throw new Error(`Invalid timeout: ${candidate}`);

  return timeoutMs;
}
