// Turns a check function into the argument schema an MCP tool advertises.
// The SDK lists the JSON shape and runs the check before the tool handler.

import type { StandardSchemaWithJSON } from "@modelcontextprotocol/server";

export function describeToolArguments<CheckedArguments>(
  argumentSchema: Record<string, unknown>,
  check: (sentArguments: unknown) => CheckedArguments,
): StandardSchemaWithJSON<CheckedArguments> {
  const schema = {
    "~standard": {
      version: 1 as const,
      vendor: "ai-browser-bridge",
      validate(sentArguments: unknown) {
        try {
          return { value: check(sentArguments) };
        } catch (error) {
          let message = String(error);

          if (error instanceof Error) message = error.message;

          return { issues: [{ message }] };
        }
      },
      jsonSchema: {
        input() {
          return argumentSchema;
        },
        output() {
          return argumentSchema;
        },
      },
    },
  };

  return schema;
}
