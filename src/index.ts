#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { runDoctor } from "./cli/doctor.js";
import { runInit } from "./cli/init.js";
import { loadConfig } from "./config/profiles.js";
import { createGoogleSeoMcpServer, SERVER_VERSION } from "./server.js";

function printHelp(): void {
  console.log(`google-seo-mcp v${SERVER_VERSION}

All-in-one, multi-client MCP server for Google Search Console, GA4,
PageSpeed Insights (CrUX), IndexNow, and automated SEO workflows.

Usage:
  google-seo-mcp [options]          Start MCP server over stdio (default)
  google-seo-mcp init               Interactive setup wizard
  google-seo-mcp doctor [options]   Verify credentials & API access

Options:
  --config <path>    Path to profiles JSON file (or set SEO_MCP_CONFIG)
  --allow-writes     Enable write tools (gsc_submit_sitemap, indexnow_submit)
  -v, --version      Show version
  -h, --help         Show this help
`);
}

interface ParsedArgs {
  command: "serve" | "init" | "doctor" | "help" | "version";
  configPath?: string;
  allowWrites: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  let command: ParsedArgs["command"] = "serve";
  let configPath: string | undefined;
  let allowWrites = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "init") {
      command = "init";
    } else if (arg === "doctor") {
      command = "doctor";
    } else if (arg === "-h" || arg === "--help") {
      command = "help";
    } else if (arg === "-v" || arg === "--version") {
      command = "version";
    } else if (arg === "--allow-writes") {
      allowWrites = true;
    } else if (arg === "--config" && argv[i + 1]) {
      configPath = argv[++i];
    } else if (arg.startsWith("--config=")) {
      configPath = arg.slice("--config=".length);
    }
  }

  return { command, configPath, allowWrites };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.command === "help") {
    printHelp();
    return;
  }

  if (args.command === "version") {
    console.log(SERVER_VERSION);
    return;
  }

  if (args.command === "init") {
    process.exitCode = await runInit();
    return;
  }

  if (args.command === "doctor") {
    process.exitCode = await runDoctor({
      configPath: args.configPath,
      allowWritesFlag: args.allowWrites,
    });
    return;
  }

  const config = loadConfig({
    configPath: args.configPath,
    allowWritesFlag: args.allowWrites,
  });

  const server = createGoogleSeoMcpServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(
    `[google-seo-mcp] Fatal error: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
});
