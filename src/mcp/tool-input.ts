// Turns a check function into the argument schema an MCP tool advertises.
// The SDK lists the JSON shape and runs the check before the tool handler.

import type { StandardSchemaWithJSON } from "@modelcontextprotocol/server";

export function describeToolInput<Output>(
  jsonSchema: Record<string, unknown>,
  check: (value: unknown) => Output,
): StandardSchemaWithJSON<Output> {
  const schema = {
    "~standard": {
      version: 1 as const,
      vendor: "ai-browser-bridge",
      validate(value: unknown) {
        try {
          return { value: check(value) };
        } catch (error) {
          let message = String(error);

          if (error instanceof Error) message = error.message;

          return { issues: [{ message }] };
        }
      },
      jsonSchema: {
        input() {
          return jsonSchema;
        },
        output() {
          return jsonSchema;
        },
      },
    },
  };

  return schema;
}
