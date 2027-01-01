# reliefweb-mcp-server - Directory Structure

Generated on: 2027-01-01 04:00:57

```text
reliefweb-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   ├── 0.3.x/
│   ├── 0.4.x/
│   ├── 0.5.x/
│   └── template.md
├── docs/
│   ├── design.md
│   └── idea.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── release-github.ts
│   ├── split-changelog.ts
│   └── tree.ts
├── skills/
│   └── reliefweb-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── mcp-server/
│   │   ├── prompts/
│   │   │   └── definitions/
│   │   │       └── crisis-briefing.prompt.ts
│   │   ├── resources/
│   │   │   ├── definitions/
│   │   │   │   ├── country.resource.ts
│   │   │   │   ├── disaster.resource.ts
│   │   │   │   └── report.resource.ts
│   │   │   └── resource-ids.ts
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── get-country.tool.ts
│   │       │   ├── get-disaster.tool.ts
│   │       │   ├── get-job.tool.ts
│   │       │   ├── get-report.tool.ts
│   │       │   ├── get-training.tool.ts
│   │       │   ├── list-countries.tool.ts
│   │       │   ├── list-sources.tool.ts
│   │       │   ├── search-disasters.tool.ts
│   │       │   ├── search-jobs.tool.ts
│   │       │   ├── search-reports.tool.ts
│   │       │   └── search-training.tool.ts
│   │       ├── country-codes.ts
│   │       ├── date-bound.ts
│   │       ├── document-sections.ts
│   │       ├── facets.ts
│   │       ├── limits.ts
│   │       ├── linked-disasters.ts
│   │       ├── pagination.ts
│   │       ├── plain-text-notice.ts
│   │       ├── profile-archive.ts
│   │       ├── report-attachments.ts
│   │       └── search-input.ts
│   ├── services/
│   │   └── reliefweb/
│   │       ├── date-utils.ts
│   │       ├── pdf-download.ts
│   │       ├── reliefweb-request.ts
│   │       ├── reliefweb-service.ts
│   │       ├── report-files.ts
│   │       ├── report-pdf-worker.ts
│   │       ├── report-pdf.ts
│   │       ├── search-facets.ts
│   │       ├── source-directory.ts
│   │       ├── types.ts
│   │       ├── upstream-errors.ts
│   │       └── vocabularies.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   └── limit-startup.test.ts
│   ├── helpers/
│   │   └── contract-error.ts
│   ├── prompts/
│   │   └── crisis-briefing.prompt.test.ts
│   ├── resources/
│   │   ├── country.resource.test.ts
│   │   ├── disaster.resource.test.ts
│   │   └── report.resource.test.ts
│   ├── scripts/
│   │   └── clean-mcpb.test.ts
│   ├── services/
│   │   ├── date-utils.test.ts
│   │   ├── reliefweb-request.test.ts
│   │   ├── reliefweb-service.test.ts
│   │   ├── report-files.test.ts
│   │   ├── upstream-errors.test.ts
│   │   └── vocabularies.test.ts
│   └── tools/
│       ├── country-codes.test.ts
│       ├── disaster-types.test.ts
│       ├── document-sections.test.ts
│       ├── get-country.tool.test.ts
│       ├── get-disaster.tool.test.ts
│       ├── get-job.tool.test.ts
│       ├── get-report.tool.test.ts
│       ├── get-training.tool.test.ts
│       ├── input-aliases.test.ts
│       ├── limits.test.ts
│       ├── list-countries.tool.test.ts
│       ├── list-sources.tool.test.ts
│       ├── markdown-parity.test.ts
│       ├── pagination.test.ts
│       ├── query-recovery.tool.test.ts
│       ├── report-attachment.test.ts
│       ├── report-facets.test.ts
│       ├── search-disasters.tool.test.ts
│       ├── search-filters.test.ts
│       ├── search-jobs.tool.test.ts
│       ├── search-options.test.ts
│       ├── search-reports-edge.tool.test.ts
│       ├── search-reports.tool.test.ts
│       ├── search-training.tool.test.ts
│       ├── security.tool.test.ts
│       ├── source-filter.test.ts
│       ├── training-default-scope.test.ts
│       ├── upstream-error-data.tool.test.ts
│       └── vocabulary-filters.tool.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CITATION.cff
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
