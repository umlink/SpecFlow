import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// Build/export first. Compare with the committed task pilot; no DB or network access.
const root = fileURLToPath(new URL("../../", import.meta.url));
const server = root + "server/";
const require = createRequire(server + "package.json");
const ts = require("typescript");
await import(pathToFileURL(require.resolve("reflect-metadata")));
const { ParseUUIDPipe } = await import(
  pathToFileURL(require.resolve("@nestjs/common"))
);
const { ROUTE_ARGS_METADATA, HTTP_CODE_METADATA } = await import(
  pathToFileURL(require.resolve("@nestjs/common/constants.js"))
);
const baseline = "b8f8274";
const previous = (file) =>
  execFileSync("git", ["show", `${baseline}:${file}`], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
const files = execFileSync("git", ["ls-files", "src/**/*controller.ts"], {
  cwd: server,
  encoding: "utf8",
})
  .trim()
  .split("\n");
const parse = (file, text) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
const decorators = (node) => ts.getDecorators(node) ?? [];
const name = (node) => node.expression.expression?.getText() ?? "";
const argument = (node) => node.expression.arguments[0];
const property = (node, key) =>
  node?.properties?.find((p) => p.name?.getText() === key)?.initializer;
const printer = ts.createPrinter({ removeComments: true });
const print = (node, source) =>
  printer.printNode(ts.EmitHint.Unspecified, node, source);
const routeMethods = (source) =>
  source.statements
    .filter(ts.isClassDeclaration)
    .flatMap((c) => c.members.filter(ts.isMethodDeclaration))
    .filter((m) =>
      decorators(m).some((d) =>
        ["Get", "Post", "Patch", "Put", "Delete", "All"].includes(name(d)),
      ),
    );
const totals = (source) => {
  const routes = routeMethods(source);
  return {
    routes: routes.length,
    methodDecorators: routes.reduce((n, m) => n + decorators(m).length, 0),
    parameterDecorators: routes.reduce(
      (n, m) => n + m.parameters.reduce((n, p) => n + decorators(p).length, 0),
      0,
    ),
    pathDecorators: routes.reduce(
      (n, m) =>
        n +
        m.parameters.flatMap(decorators).filter((d) => name(d) === "Param")
          .length,
      0,
    ),
  };
};
const samples = [
  ...Array.from(
    { length: 8 },
    (_, i) => `abcdef01-abcd-${i + 1}abc-8abc-abcdef012345`,
  ),
  "00000000-0000-0000-0000-000000000000",
  "ffffffff-ffff-ffff-ffff-ffffffffffff",
  "fFfFfFfF-fFfF-fFfF-fFfF-fFfFfFfFfFfF",
  "",
  "invalid",
  "abcdef01-abcd-0abc-8abc-abcdef012345",
  "abcdef01-abcd-9abc-8abc-abcdef012345",
  "abcdef01-abcd-7abc-7abc-abcdef012345",
  "abcdef01-abcd-7abc-cabc-abcdef012345",
  "abcdef01-abcd-7abc-8abc-abcdef012345\n",
].flatMap((s) => [s, s.toUpperCase()]);
const report = {
  baseline,
  controllers: files.length,
  changedControllerFiles: 0,
  migratedOperations: 0,
  unchangedMethodBodies: 0,
  uuidParametersChecked: 0,
  uuidValueComparisons: 0,
  before: {},
  after: {},
};
const oldUuidParams = new Map();
let canonicalKeys = 0;
for (const file of files) {
  const beforeText = previous("server/" + file),
    afterText = readFileSync(server + file, "utf8");
  const before = parse(file, beforeText),
    after = parse(file, afterText);
  if (beforeText !== afterText) report.changedControllerFiles++;
  for (const [which, source] of [
    ["before", before],
    ["after", after],
  ])
    for (const [key, count] of Object.entries(totals(source)))
      report[which][key] = (report[which][key] ?? 0) + count;
  const compiled = await import(
    pathToFileURL(server + file.replace("src/", "dist/").replace(".ts", ".js"))
  );
  for (const cls of before.statements.filter(ts.isClassDeclaration)) {
    const nextClass = after.statements.find(
      (c) => ts.isClassDeclaration(c) && c.name.text === cls.name.text,
    );
    assert(nextClass);
    assert.deepEqual(
      decorators(cls).map((d) => print(d, before)),
      decorators(nextClass).map((d) => print(d, after)),
    );
    for (const method of cls.members.filter(ts.isMethodDeclaration)) {
      const next = nextClass.members.find(
        (m) =>
          ts.isMethodDeclaration(m) &&
          m.name.getText() === method.name.getText(),
      );
      assert(next);
      assert.equal(
        print(method.body, before),
        print(next.body, after),
        file + ":" + method.name.getText(),
      );
      report.unchangedMethodBodies++;
      const retained = (d) =>
        ![
          "ApiOperation",
          "ApiResponse",
          "SerializeOptions",
          "HttpCode",
          "ApiEndpoint",
          "ApiRawEndpoint",
          "ApiHeader",
          "ApiIdempotencyHeader",
        ].includes(name(d));
      assert.deepEqual(
        decorators(method)
          .filter(retained)
          .map((d) => print(d, before)),
        decorators(next)
          .filter(retained)
          .map((d) => print(d, after)),
        file + ": route/protection decorators",
      );
      const nonPath = (m, sf) =>
        m.parameters
          .filter((p) => !decorators(p).some((d) => name(d) === "Param"))
          .map((p) => print(p, sf));
      assert.deepEqual(
        nonPath(method, before),
        nonPath(next, after),
        file + ": non-path parameter declarations",
      );
      const op = decorators(method).find((d) => name(d) === "ApiOperation");
      if (op) report.migratedOperations++;
      if (op) {
        const oldCode = decorators(method).find((d) => name(d) === "HttpCode");
        const isPost = decorators(method).some((d) => name(d) === "Post");
        const oldStatus = oldCode
          ? Number(argument(oldCode).getText())
          : isPost
            ? 201
            : 200;
        const newStatus = Reflect.getMetadata(
          HTTP_CODE_METADATA,
          compiled[cls.name.text].prototype[method.name.getText()],
        );
        // The native HTML handler already sends reply.code(200); now its metadata agrees.
        if (
          file.endsWith("requirement-preview.controller.ts") &&
          method.name.getText() === "render"
        )
          assert.equal(newStatus, 200);
        else assert.equal(newStatus, oldStatus, file + ": HTTP status");
      }
      const operationId = op
        ? property(argument(op), "operationId").text
        : undefined;
      const uuidFields = new Set();
      const metadata =
        Reflect.getMetadata(
          ROUTE_ARGS_METADATA,
          compiled[cls.name.text],
          method.name.getText(),
        ) ?? {};
      for (const param of method.parameters) {
        const decorator = decorators(param).find((d) => name(d) === "Param");
        if (!decorator || decorator.expression.arguments.length < 2) continue;
        const [key, pipe] = decorator.expression.arguments;
        if (!(
          pipe.getText() === "uuid" ||
          (ts.isNewExpression(pipe) &&
            pipe.expression.getText() === "ParseUUIDPipe")
        ))
          continue;
        const v7 = pipe.getText() === "uuid" || pipe.arguments?.length;
        const native = new ParseUUIDPipe(v7 ? { version: "7" } : undefined);
        const entry = Object.entries(metadata).find(
          ([keyName, value]) =>
            keyName.startsWith("5:") &&
            (value.data === key.text ||
              (value.data === undefined && value.schema?.shape?.[key.text])),
        );
        assert(entry, file + ":" + key.text);
        const schema =
          entry[1].data === key.text
            ? entry[1].schema
            : entry[1].schema.shape[key.text];
        assert(schema);
        // Binding aliases must still provide exactly the identifiers used by the unchanged body.
        const binding = next.parameters[entry[1].index].name;
        if (ts.isObjectBindingPattern(binding)) {
          const element = binding.elements.find(
            (e) => (e.propertyName ?? e.name).getText() === key.text,
          );
          assert.equal(element?.name.getText(), param.name.getText());
        } else assert.equal(binding.getText(), param.name.getText());
        for (const value of samples) {
          const accepts = await native.transform(value, { type: "param" }).then(
            () => true,
            () => false,
          );
          const result = schema.safeParse(value);
          assert.equal(result.success, accepts, `${file}:${key.text}:${value}`);
          if (result.success) assert.equal(result.data, value);
          report.uuidValueComparisons++;
        }
        report.uuidParametersChecked++;
        uuidFields.add(key.text);
      }
      if (operationId) oldUuidParams.set(operationId, uuidFields);
    }
  }
}
const beforeDoc = JSON.parse(previous("server/openapi.json"));
const afterDoc = JSON.parse(readFileSync(server + "openapi.json", "utf8"));
assert.deepEqual(
  { ...afterDoc, paths: undefined },
  { ...beforeDoc, paths: undefined },
);
function resolve(value, doc) {
  if (Array.isArray(value)) return value.map((v) => resolve(v, doc));
  if (!value || typeof value !== "object") return value;
  if (value.$ref) {
    const target = value.$ref
      .slice(2)
      .split("/")
      .reduce((v, k) => v[k], doc);
    return {
      ...resolve(target, doc),
      ...resolve(
        Object.fromEntries(Object.entries(value).filter(([k]) => k !== "$ref")),
        doc,
      ),
    };
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, resolve(v, doc)]),
  );
}
let operations = 0,
  changedParameterOperations = 0;
assert.deepEqual(
  Object.keys(afterDoc.paths).sort(),
  Object.keys(beforeDoc.paths).sort(),
);
for (const [path, item] of Object.entries(beforeDoc.paths)) {
  for (const [verb, original] of Object.entries(item)) {
    if (
      !["get", "post", "patch", "put", "delete", "options", "head"].includes(
        verb,
      )
    )
      continue;
    const a = resolve(original, beforeDoc),
      b = resolve(afterDoc.paths[path][verb], afterDoc);
    const normalize = (op) => {
      if (op.parameters)
        op.parameters.sort((a, b) =>
          (a.in + ":" + a.name).localeCompare(b.in + ":" + b.name),
        );
    };
    normalize(a);
    normalize(b);
    if (JSON.stringify(a.parameters) !== JSON.stringify(b.parameters))
      changedParameterOperations++;
    for (const op of [a, b])
      for (const param of op.parameters ?? [])
        if (
          param.in === "path" &&
          oldUuidParams.get(original.operationId)?.has(param.name)
        )
          delete param.schema;
    const keys =
      b.parameters?.filter(
        (p) => p.in === "header" && p.name.toLowerCase() === "idempotency-key",
      ) ?? [];
    if (keys.length) {
      canonicalKeys++;
      assert.deepEqual(keys, [
        {
          name: "idempotency-key",
          in: "header",
          required: true,
          schema: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            pattern: "^[\\x21-\\x7e]{1,64}$",
          },
        },
      ]);
      const oldKeys = a.parameters.filter(
        (p) => p.in === "header" && p.name.toLowerCase() === "idempotency-key",
      );
      assert(oldKeys.length > 0);
      for (const op of [a, b])
        op.parameters = op.parameters.filter(
          (p) =>
            !(p.in === "header" && p.name.toLowerCase() === "idempotency-key"),
        );
    }
    assert.deepEqual(
      b,
      a,
      original.operationId + ": unexpected contract change",
    );
    operations++;
  }
}
report.contract = {
  paths: Object.keys(afterDoc.paths).length,
  operations,
  changedParameterOperations,
  canonicalIdempotencyHeaders: canonicalKeys,
  equalOutsideDocumentedPathAndHeaderChanges: true,
  successErrorSecurityBodiesQueriesDescriptionsPreserved: true,
  snapshotsEqual:
    readFileSync(server + "openapi.json", "utf8") ===
    readFileSync(root + "web/openapi.json", "utf8"),
};
report.classAndProtectionDecoratorsPreserved = true;
report.nonPathParametersPreserved = true;
const changedSource = execFileSync(
  "git",
  ["diff", "--name-only", baseline, "--", "server/src"],
  {
    cwd: root,
    encoding: "utf8",
  },
)
  .trim()
  .split("\n")
  .filter(Boolean);
assert(
  changedSource.every(
    (file) =>
      file.endsWith(".controller.ts") ||
      [
        "server/src/common/decorators/api-endpoint.ts",
        "server/src/common/dto/project-params.dto.ts",
      ].includes(file),
  ),
);
report.servicesGuardsTransactionsAndGlobalPipelineUnchanged = true;
report.mcpUnchanged =
  previous("server/src/modules/developer-access/mcp.controller.ts") ===
  readFileSync(
    server + "src/modules/developer-access/mcp.controller.ts",
    "utf8",
  );
console.log(JSON.stringify(report, null, 2));
