// -----------------------------------------------------------------------------
// Copyright (C) 2025 Instituto Nacional de Estadística (INE)
// EUPL-1.2 adaptation of the INE MCP tools, schemas, validations, source
// attribution and five-step workflow for ChatGPT Sites Worker gateways.
// See LICENSE and NOTICE.md.
// Original project: https://github.com/es-ine/mcp
// -----------------------------------------------------------------------------

import { INE_TABLE_URL, ineGet, ineGetAllPages, search, searchMultiple, filterItems, handleApiError } from "./ine-client.js";

const FLOW_TTL_MS = 12 * 60 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TV_PATTERN = /^\d+:\d*$/;
const DATE_PATTERN = /^\d{8}(:(\d{8})?)?(,\d{8}:(\d{8})?)*$/;
const NOTHING_FOUND = "Do not invent data or search the web. First try other operations or tables with these tools. If doubt persists, ask one or two specific questions to refine the request, then repeat. If the INE API still has no data, say: I cannot find the information in the INE API.";

class InputError extends Error { constructor(message) { super(message); this.name = "InputError"; } }
class BlockedError extends Error {
  constructor(message, step, next) { super(message); this.name = "BlockedError"; this.step = step; this.next = next; }
}
class StorageError extends Error { constructor(message) { super(message); this.name = "StorageError"; } }

function toolResult(payload, isError = false) {
  return { isError, content: [{ type: "text", text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2) }] };
}
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function assertRecord(value, label) { if (!isRecord(value)) throw new InputError(label + " must be an object."); }
function assertOnlyKeys(value, allowed, label) {
  const extra = Object.keys(value).filter((key) => !allowed.includes(key));
  if (extra.length) throw new InputError(label + " contains unsupported field(s): " + extra.join(", ") + ".");
}
function str(value, label, { min, max, pattern } = {}) {
  if (typeof value !== "string") throw new InputError(label + " must be a string.");
  const output = value.trim();
  if (min !== undefined && output.length < min) throw new InputError(label + " is too short.");
  if (max !== undefined && output.length > max) throw new InputError(label + " is too long.");
  if (pattern && !pattern.test(output)) throw new InputError(label + " has an invalid format.");
  return output;
}
function maybeStr(value, label, options) { return value === undefined || value === null ? null : str(value, label, options); }
function strList(value, label, max = Infinity) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new InputError(label + " must be an array of strings.");
  if (value.length > max) throw new InputError(label + " may contain at most " + max + " item(s).");
  return value.map((entry, i) => str(entry, label + "[" + i + "]"));
}
function integer(value, label, { fallback, min, max, nullable = false } = {}) {
  if (value === undefined) return fallback;
  if (value === null && nullable) return null;
  if (!Number.isInteger(value)) throw new InputError(label + " must be an integer.");
  if (min !== undefined && value < min) throw new InputError(label + " must be at least " + min + ".");
  if (max !== undefined && value > max) throw new InputError(label + " must be no more than " + max + ".");
  return value;
}
function flowId(value) { return str(value, "flow_id", { min: 36, max: 36, pattern: UUID_PATTERN }); }
function requestList(value, label, max = Infinity) {
  if (!Array.isArray(value) || value.length < 1) throw new InputError(label + " must contain at least one request.");
  if (value.length > max) throw new InputError(label + " may contain at most " + max + " request(s).");
  return value;
}

function validate(name, args) {
  assertRecord(args, "arguments");
  switch (name) {
    case "ine_select_operation":
      assertOnlyKeys(args, ["queries"], name);
      return { queries: strList(args.queries, "queries", 15) };
    case "ine_select_multiple_tables": {
      assertOnlyKeys(args, ["flow_id", "operations", "top_n", "geo", "det"], name);
      const operations = requestList(args.operations, "operations", 10).map((item, i) => {
        assertRecord(item, "operations[" + i + "]");
        assertOnlyKeys(item, ["operation_id", "queries"], "operations[" + i + "]");
        return {
          operation_id: str(item.operation_id, "operation_id", { min: 1, max: 50 }),
          queries: strList(item.queries, "queries", 15),
        };
      });
      return {
        flow_id: flowId(args.flow_id), operations,
        top_n: integer(args.top_n, "top_n", { fallback: 100, min: 1, max: 500 }),
        geo: integer(args.geo, "geo", { min: 0, max: 1, nullable: true }),
        det: integer(args.det, "det", { fallback: 0, min: 0, max: 2, nullable: true }),
      };
    }
    case "ine_select_multiple_table_groups":
      assertOnlyKeys(args, ["flow_id", "requests"], name);
      return {
        flow_id: flowId(args.flow_id),
        requests: requestList(args.requests, "requests").map((item, i) => {
          assertRecord(item, "requests[" + i + "]");
          assertOnlyKeys(item, ["table_id", "query_filter", "top_n"], "requests[" + i + "]");
          return {
            table_id: str(item.table_id, "table_id"),
            query_filter: maybeStr(item.query_filter, "query_filter"),
            top_n: integer(item.top_n, "top_n", { fallback: 50, min: 1, max: 50 }),
          };
        }),
      };
    case "ine_select_multiple_values":
      assertOnlyKeys(args, ["flow_id", "requests", "det"], name);
      return {
        flow_id: flowId(args.flow_id),
        requests: requestList(args.requests, "requests", 20).map((item, i) => {
          assertRecord(item, "requests[" + i + "]");
          assertOnlyKeys(item, ["table_id", "group_id", "queries", "top_n"], "requests[" + i + "]");
          return {
            table_id: str(item.table_id, "table_id"),
            group_id: str(item.group_id, "group_id"),
            queries: strList(item.queries, "queries", 15),
            top_n: integer(item.top_n, "top_n", { fallback: 50, min: 1, max: 300 }),
          };
        }),
        det: integer(args.det, "det", { fallback: 0, min: 0, max: 2, nullable: true }),
      };
    case "ine_select_multiple_table_data":
      assertOnlyKeys(args, ["flow_id", "requests", "det", "tip"], name);
      return {
        flow_id: flowId(args.flow_id),
        requests: requestList(args.requests, "requests", 20).map((item, i) => {
          assertRecord(item, "requests[" + i + "]");
          assertOnlyKeys(item, ["table_id", "tv", "nult", "date"], "requests[" + i + "]");
          if (!Array.isArray(item.tv)) throw new InputError("tv must be an array of strings.");
          const nult = item.nult === undefined || item.nult === null ? null : integer(item.nult, "nult", { min: 1, max: 100 });
          return {
            table_id: str(item.table_id, "table_id", { min: 1, max: 100 }),
            tv: item.tv.map((value, j) => str(value, "tv[" + j + "]")),
            nult,
            date: maybeStr(item.date, "date", { max: 50, pattern: DATE_PATTERN }),
          };
        }),
        det: integer(args.det, "det", { fallback: 2, min: 0, max: 2, nullable: true }),
        tip: maybeStr(args.tip, "tip", { pattern: /^(A|M|AM)$/ }) ?? "A",
      };
    default: throw new InputError("Unknown INE tool: " + name + ".");
  }
}

function database(env) {
  if (!env?.DB || typeof env.DB.prepare !== "function") {
    throw new StorageError("The Site D1 binding 'DB' is unavailable; the INE flow cannot be stored safely.");
  }
  return env.DB;
}
function authenticatedUser(request) {
  const id = request?.headers?.get("oai-authenticated-user-id");
  if (!id) throw new StorageError("The INE flow requires an authenticated Site user.");
  return id;
}
function flowState(operations) {
  const catalog = {};
  for (const item of operations) {
    if (!isRecord(item) || item.Id === undefined || item.Id === null) continue;
    const id = String(item.Id);
    catalog[id] = {
      id,
      code: item.Codigo == null ? null : String(item.Codigo),
      name: item.Nombre == null ? null : String(item.Nombre),
    };
  }
  return { operations: catalog, tables: {}, groups: {}, values: {} };
}
async function createFlow(env, request, operations) {
  const db = database(env);
  const user = authenticatedUser(request);
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.prepare("DELETE FROM ine_flow_state WHERE expires_at <= ?").bind(now).run();
  await db.prepare(
    "INSERT INTO ine_flow_state (user_id, flow_id, state_json, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(user, id, JSON.stringify(flowState(operations)), now, now, now + FLOW_TTL_MS).run();
  return id;
}
async function loadFlow(env, request, id) {
  const db = database(env);
  const user = authenticatedUser(request);
  const now = Date.now();
  const row = await db.prepare(
    "SELECT state_json, expires_at FROM ine_flow_state WHERE user_id = ? AND flow_id = ? LIMIT 1",
  ).bind(user, id).first();
  if (!row || Number(row.expires_at) <= now) {
    if (row) await db.prepare("DELETE FROM ine_flow_state WHERE user_id = ? AND flow_id = ?").bind(user, id).run();
    throw new BlockedError(
      "BLOCKED: flow_id '" + id + "' is missing or expired. Start a new sequence with ine_select_operation.",
      1, "Step 1: Call ine_select_operation to start a new flow and receive a flow_id.",
    );
  }
  let state;
  try { state = JSON.parse(row.state_json); }
  catch { throw new StorageError("The stored INE flow could not be decoded. Start a new sequence."); }
  if (!isRecord(state) || !isRecord(state.operations) || !isRecord(state.tables) ||
      !isRecord(state.groups) || !isRecord(state.values)) {
    throw new StorageError("The stored INE flow has an invalid shape. Start a new sequence.");
  }
  state._user = user;
  state._id = id;
  return state;
}
async function saveFlow(env, state) {
  const now = Date.now();
  const serializable = { operations: state.operations, tables: state.tables, groups: state.groups, values: state.values };
  const saved = await database(env).prepare(
    "UPDATE ine_flow_state SET state_json = ?, updated_at = ?, expires_at = ? WHERE user_id = ? AND flow_id = ?",
  ).bind(JSON.stringify(serializable), now, now + FLOW_TTL_MS, state._user, state._id).run();
  if (saved?.meta?.changes === 0) {
    throw new BlockedError("BLOCKED: flow_id '" + state._id + "' expired before saving. Start a new sequence.",
      1, "Step 1: Call ine_select_operation to start a new flow and receive a flow_id.");
  }
}
function findOperation(catalog, idOrCode) {
  const key = String(idOrCode).trim();
  if (Object.hasOwn(catalog, key)) return catalog[key];
  const code = key.toUpperCase();
  return Object.values(catalog).find((item) => item.code?.toUpperCase() === code) || null;
}
function verifyStep(state, tableId, step) {
  const checks = [
    [2, "ine_select_multiple_tables", "table does not originate from a search in this flow", "Call Step 2 with an operation from Step 1, then choose a returned table."],
    [3, "ine_select_multiple_table_groups", "variables/groups have not been queried for this table", "Call Step 3 for the selected table."],
    [4, "ine_select_multiple_values", "values have not been queried for this table", "Call Step 4 with group IDs returned by Step 3."],
  ];
  const key = String(tableId);
  for (const [needed, tool, why, next] of checks) {
    if (needed >= step) continue;
    const exists = needed === 2 ? Object.hasOwn(state.tables, key)
      : needed === 3 ? Object.hasOwn(state.groups, key) : Object.hasOwn(state.values, key);
    if (!exists) return {
      table_id: key,
      error: "BLOCKED: Cannot execute step " + step + " without completing step " + needed +
        " (" + tool + ") for table '" + tableId + "': " + why + ".",
      required_step: needed, next_step: next,
    };
  }
  return null;
}
function validateTv(state, tableId, filters) {
  const key = String(tableId);
  const prior = state.values[key];
  const groups = new Set((state.groups[key] || []).map(String));
  const fks = new Set((prior?.fks || []).map(String));
  const pairs = new Set((prior?.pairs || []).map(String));
  for (const raw of filters) {
    const filter = raw.trim();
    if (!TV_PATTERN.test(filter)) {
      return "Filter '" + raw + "' does not match FK_Variable:Id format, e.g. '115:31' or '18:'.";
    }
    const [fk, valueId = ""] = filter.split(":");
    if (groups.has(fk) && !fks.has(fk)) {
      return "FATAL ERROR IN FILTER '" + filter + "': Group ID '" + fk +
        "' was used instead of the FK_Variable returned in Step 4. Use the exact FK_Variable:Id pair.";
    }
    if (!fks.has(fk)) {
      return "FK_Variable '" + fk + "' was not found in values queried for table " + tableId + ". Use the exact field returned by Step 4.";
    }
    if (valueId && !pairs.has(fk + ":" + valueId)) {
      return "Value '" + valueId + "' was not returned for FK_Variable '" + fk + "' in table " + tableId + ".";
    }
  }
  return null;
}
function mergeValues(state, tableId, items) {
  const key = String(tableId);
  const prior = state.values[key] || { fks: [], pairs: [] };
  const fks = new Set(prior.fks.map(String));
  const pairs = new Set(prior.pairs.map(String));
  for (const item of items) {
    fks.add(String(item.FK_Variable));
    pairs.add(String(item.FK_Variable) + ":" + String(item.Id));
  }
  state.values[key] = { fks: [...fks], pairs: [...pairs] };
}
async function selectOperation(input, context) {
  const catalog = await ineGetAllPages("OPERACIONES_DISPONIBLES");
  if (!catalog.length) return { error: "Could not retrieve INE statistical operations.", next_step: NOTHING_FOUND };
  const id = await createFlow(context.env, context.request, catalog);
  const filtered = !input.queries?.length
    ? filterItems(catalog, null, 500)
    : searchMultiple(catalog, input.queries, 100, true);
  return {
    flow_id: id,
    usage_rules: "Use live INE results only. Keep this flow_id through Steps 2 to 5. Use operation IDs/codes from this catalog, table/group IDs from prior steps, and build tv from FK_Variable:Id returned by Step 4.",
    total_operations: filtered.total_catalog,
    ...(input.queries?.length ? { queries: input.queries, matches: filtered.matches, filter_mode: filtered.filter_mode, truncated: filtered.truncated } : {}),
    operations: filtered.items,
    next_step: "Step 2: Call ine_select_multiple_tables with candidate operation IDs in one call. Pass this flow_id unchanged.",
  };
}

async function selectTables(input, context) {
  const state = await loadFlow(context.env, context.request, input.flow_id);
  const liveItems = await ineGetAllPages("OPERACIONES_DISPONIBLES");
  const liveCatalog = flowState(liveItems).operations;
  const blocked = [];
  const selectedOperations = new Map();

  for (const item of input.operations) {
    const prior = findOperation(state.operations, item.operation_id);
    if (!prior) {
      blocked.push({
        operation_id: item.operation_id,
        error: "BLOCKED: Operation '" + item.operation_id + "' was not in Step 1 for this flow. Use an operation ID/code returned there.",
        required_step: 1, next_step: "Call ine_select_operation first.",
      });
      continue;
    }
    const live = findOperation(liveCatalog, prior.id);
    if (!live) {
      blocked.push({
        operation_id: item.operation_id,
        error: "BLOCKED: Operation '" + item.operation_id + "' is absent from the current INE catalog. Repeat Step 1.",
        required_step: 1, next_step: "Call ine_select_operation to refresh the live INE catalog.",
      });
      continue;
    }
    if (!selectedOperations.has(live.id)) selectedOperations.set(live.id, { operation: live, filter: item });
  }

  const query = {};
  if (input.geo !== null) query.geo = input.geo;
  if (input.det !== null) query.det = input.det;
  const rows = await Promise.all([...selectedOperations.values()].map(async ({ operation, filter }) => {
    try {
      const tables = await ineGetAllPages("TABLAS_OPERACION/" + operation.id, query);
      if (!tables.length) {
        const message = input.geo === null
          ? "No tables found for operation " + operation.id + "."
          : "No tables found for operation " + operation.id + " with geo=" + input.geo + ", det=" + input.det + ". Retry without geo.";
        return { operation_id: operation.id, error: message, next_step: NOTHING_FOUND };
      }
      for (const table of tables) {
        if (isRecord(table) && table.Id != null) {
          state.tables[String(table.Id)] = {
            name: table.Nombre == null ? null : String(table.Nombre),
            operation_id: String(operation.id),
          };
        }
      }
      const filtered = search(tables, filter.queries, input.top_n);
      return {
        operation_id: operation.id, queries: filter.queries,
        total_tables: filtered.total_catalog, matches: filtered.matches,
        filter_mode: filtered.filter_mode, truncated: filtered.truncated, tables: filtered.items,
      };
    } catch (error) {
      return { operation_id: operation.id, error: handleApiError(error) };
    }
  }));
  await saveFlow(context.env, state);
  return {
    total_operations_queried: selectedOperations.size,
    results_by_operation: [...rows, ...blocked],
    next_step: "Step 3: Call ine_select_multiple_table_groups for selected table IDs. Pass the same flow_id.",
  };
}

async function selectGroups(input, context) {
  const state = await loadFlow(context.env, context.request, input.flow_id);
  const results = await Promise.all(input.requests.map(async (item) => {
    const tableId = String(item.table_id);
    const blocked = verifyStep(state, tableId, 3);
    if (blocked) return blocked;
    try {
      const groups = await ineGet("GRUPOS_TABLA/" + tableId);
      if (!Array.isArray(groups) || groups.length === 0) {
        return { table_id: tableId, error: "Could not retrieve variables for table '" + tableId + "'.", next_step: NOTHING_FOUND };
      }
      state.groups[tableId] = groups.filter((group) => isRecord(group) && group.Id != null).map((group) => String(group.Id));
      const filtered = filterItems(groups, item.query_filter, item.top_n ?? 50);
      return {
        table_id: tableId, query_filter: item.query_filter,
        total_variables: filtered.total_catalog, truncated: filtered.truncated,
        selected_variables: filtered.items,
      };
    } catch (error) { return { table_id: tableId, error: handleApiError(error) }; }
  }));
  await saveFlow(context.env, state);
  return {
    total_requests: input.requests.length, results_by_table: results,
    next_step: "Step 4: Call ine_select_multiple_values once for the selected groups. Use each variable Id as group_id and pass the same flow_id.",
  };
}

async function selectValues(input, context) {
  const state = await loadFlow(context.env, context.request, input.flow_id);
  const results = await Promise.all(input.requests.map(async (item) => {
    const tableId = String(item.table_id);
    const groupId = String(item.group_id);
    const blocked = verifyStep(state, tableId, 4);
    if (blocked) return { ...blocked, group_id: groupId };
    if (!(state.groups[tableId] || []).includes(groupId)) {
      return {
        table_id: tableId, group_id: groupId,
        error: "BLOCKED: group_id '" + groupId + "' was not returned for table '" + tableId + "' by Step 3.",
        required_step: 3, next_step: "Call ine_select_multiple_table_groups and use a returned variable Id.",
      };
    }
    try {
      const values = await ineGet("VALORES_GRUPOSTABLA/" + tableId + "/" + groupId, [["det", "0"]]);
      if (!Array.isArray(values) || values.length === 0) {
        return {
          table_id: tableId, group_id: groupId,
          error: "Could not retrieve values for table '" + tableId + "' and group '" + groupId + "'.",
          selected_values: [], next_step: NOTHING_FOUND,
        };
      }
      const missingFields = values.some((value) =>
        !isRecord(value) || value.Id == null || value.FK_Variable == null,
      );
      if (missingFields) {
        return {
          table_id: tableId, group_id: groupId,
          error: "Cannot construct tv safely: the live INE response lacks Id or FK_Variable even with det=0. Do not guess identifiers.",
          selected_values: [],
        };
      }
      mergeValues(state, tableId, values);
      const filtered = search(values, item.queries, item.top_n ?? 50);
      return {
        table_id: tableId, group_id: groupId, queries: item.queries,
        total_values: filtered.total_catalog, filter_mode: filtered.filter_mode,
        truncated: filtered.truncated, selected_values: filtered.items,
      };
    } catch (error) {
      return { table_id: tableId, group_id: groupId, error: handleApiError(error) };
    }
  }));
  await saveFlow(context.env, state);
  return {
    total_requests_processed: input.requests.length, results,
    next_step: "Step 5: Call ine_select_multiple_table_data with FK_Variable:Id filters from these values. If no period was given, latest data (nult=1) is used. Pass the same flow_id.",
  };
}

async function selectData(input, context) {
  const state = await loadFlow(context.env, context.request, input.flow_id);
  const results = await Promise.all(input.requests.map(async (item) => {
    const tableId = String(item.table_id);
    const blocked = verifyStep(state, tableId, 5);
    if (blocked) return blocked;
    const filterError = validateTv(state, tableId, item.tv);
    if (filterError) return {
      table_id: tableId, applied_filters: item.tv,
      error: "BLOCKED: " + filterError, required_step: 4,
      next_step: "Call ine_select_multiple_values and build every tv filter from its FK_Variable and Id fields.",
    };

    let nult = item.nult;
    let date = item.date;
    let notice;
    if (nult !== null && date !== null) {
      notice = "Both nult and date were specified; nult was applied and date ignored.";
      date = null;
    }
    let period;
    if (nult === null && date === null) {
      nult = 1;
      period = "latest available data (nult=1 applied automatically: no period indicated)";
    } else if (nult !== null) period = "latest " + nult + " period(s) (nult=" + nult + ")";
    else period = "date=" + date;

    const query = item.tv.map((filter) => ["tv", filter.trim()]);
    if (nult !== null) query.push(["nult", String(nult)]);
    else query.push(["date", date]);
    if (input.det !== null) query.push(["det", String(input.det)]);
    if (input.tip !== null) query.push(["tip", input.tip]);

    try {
      const response = await ineGet("DATOS_TABLA/" + tableId, query);
      if (!response || (Array.isArray(response) && response.length === 0)) {
        return {
          table_id: tableId, applied_filters: item.tv,
          error: "No data obtained for table '" + tableId + "' with the specified filters.",
          next_step: NOTHING_FOUND,
        };
      }
      const data = isRecord(response) ? response.Data : response;
      const table = state.tables[tableId];
      const operation = table ? state.operations[table.operation_id] : null;
      const source = {
        operation: { id: operation?.id ?? table?.operation_id ?? null, name: operation?.name ?? null },
        table: {
          id: tableId, name: table?.name ?? null,
          url: INE_TABLE_URL.replace("{table_id}", encodeURIComponent(tableId)),
        },
        applied_filters: item.tv, period,
      };
      const count = Array.isArray(data) ? data.length : (data ? 1 : 0);
      return {
        table_id: tableId, source, applied_filters: item.tv, applied_period: period,
        total_observations: count, results: response, ...(notice ? { notice } : {}),
      };
    } catch (error) { return { table_id: tableId, error: handleApiError(error) }; }
  }));
  return {
    total_requests_processed: input.requests.length,
    response_reminder: "Include operation name/ID, table name/ID/official URL, applied filters and period for every data item.",
    results,
  };
}

async function runTool(name, args, context) {
  let input;
  try { input = validate(name, args); }
  catch (error) { return toolResult(error.message, true); }
  try {
    const payload = name === "ine_select_operation" ? await selectOperation(input, context)
      : name === "ine_select_multiple_tables" ? await selectTables(input, context)
        : name === "ine_select_multiple_table_groups" ? await selectGroups(input, context)
          : name === "ine_select_multiple_values" ? await selectValues(input, context)
            : await selectData(input, context);
    return toolResult(payload);
  } catch (error) {
    if (error instanceof BlockedError) {
      return toolResult({ error: error.message, required_step: error.step, next_step: error.next }, true);
    }
    if (error instanceof StorageError) return toolResult(error.message, true);
    return toolResult(handleApiError(error), true);
  }
}

const flowIdSchema = {
  type: "string", format: "uuid",
  description: "flow_id returned by ine_select_operation. Pass it unchanged through every step; Sites does not keep an MCP session.",
};
const queriesSchema = {
  type: "array", maxItems: 15, items: { type: "string" },
  description: "Search terms; accents, plurals and approximate word roots are matched literally.",
};

export const INE_TOOL_DEFINITIONS = [
  {
    name: "ine_select_operation", title: "List INE statistical operations",
    description: "Step 1. Use first for Spanish official statistics. Queries the live INE operations catalog and returns operation IDs/codes plus a flow_id. Search matches operation names and descriptions. Use returned operations in Step 2.",
    inputSchema: { type: "object", properties: {
      queries: { ...queriesSchema, description: "Up to 15 search phrases, synonyms, acronyms, official names and separate keywords. Omit to return the full catalog." },
    }, additionalProperties: false },
    annotations: { title: "List INE statistical operations", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "ine_select_multiple_tables", title: "Select multiple tables across INE operations in parallel",
    description: "Step 2. Query candidate operations together after Step 1. Each operation_id must come from that flow's live catalog. Select suitable table(s) and pass the same flow_id.",
    inputSchema: { type: "object", properties: {
      flow_id: flowIdSchema,
      operations: { type: "array", minItems: 1, maxItems: 10, items: { type: "object", properties: {
        operation_id: { type: "string", minLength: 1, maxLength: 50, description: "Operation ID or official code from Step 1." },
        queries: queriesSchema,
      }, required: ["operation_id"], additionalProperties: false } },
      top_n: { type: "integer", minimum: 1, maximum: 500, default: 100 },
      geo: { type: ["integer", "null"], minimum: 0, maximum: 1, description: "0=national, 1=regions/provinces, null=all. Avoid unless needed." },
      det: { type: ["integer", "null"], minimum: 0, maximum: 2, default: 0 },
    }, required: ["flow_id", "operations"], additionalProperties: false },
    annotations: { title: "Select multiple tables across INE operations in parallel", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "ine_select_multiple_table_groups", title: "List or select groups/variables from INE tables",
    description: "Step 3. Retrieve variables for tables returned by Step 2 in the same flow_id. Group Ids returned here are used as group_id in Step 4.",
    inputSchema: { type: "object", properties: {
      flow_id: flowIdSchema,
      requests: { type: "array", minItems: 1, items: { type: "object", properties: {
        table_id: { type: "string", description: "Table ID returned by Step 2." },
        query_filter: { type: "string", description: "Optional literal filter on variable names." },
        top_n: { type: ["integer", "null"], minimum: 1, maximum: 50, default: 50 },
      }, required: ["table_id"], additionalProperties: false } },
    }, required: ["flow_id", "requests"], additionalProperties: false },
    annotations: { title: "List or select groups/variables from INE tables", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "ine_select_multiple_values", title: "Select values for multiple INE variables simultaneously",
    description: "Step 4. Retrieve values for groups from Step 3. The server calls INE with det=0 so values expose FK_Variable and Id. Build Step 5 tv as FK_Variable:Id, never group_id:Id. Pass the same flow_id.",
    inputSchema: { type: "object", properties: {
      flow_id: flowIdSchema,
      requests: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", properties: {
        table_id: { type: "string", description: "Table ID from Step 2." },
        group_id: { type: "string", description: "Variable Id from Step 3." },
        queries: queriesSchema,
        top_n: { type: ["integer", "null"], minimum: 1, maximum: 300, default: 50 },
      }, required: ["table_id", "group_id"], additionalProperties: false } },
      det: { type: ["integer", "null"], minimum: 0, maximum: 2, default: 0 },
    }, required: ["flow_id", "requests"], additionalProperties: false },
    annotations: { title: "Select values for multiple INE variables simultaneously", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "ine_select_multiple_table_data", title: "Select data from multiple INE tables with filters",
    description: "Step 5. After Steps 2 to 4, retrieve current observations using the same flow_id. Each tv must be FK_Variable:Id and match a Step 4 value. Without nult or date, requests latest data (nult=1). Returns operation/table attribution, applied filters and official table URL.",
    inputSchema: { type: "object", properties: {
      flow_id: flowIdSchema,
      requests: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", properties: {
        table_id: { type: "string", minLength: 1, maxLength: 100, description: "Table ID from Step 2." },
        tv: { type: "array", items: { type: "string", pattern: "^\\d+:\\d*$", description: "INE filter in FK_Variable:Id format from Step 4." } },
        nult: { type: "integer", minimum: 1, maximum: 100, description: "Number of latest periods." },
        date: { type: "string", maxLength: 50, pattern: "^\\d{8}(:(\\d{8})?)?(,\\d{8}:(\\d{8})?)*$", description: "Period/range in YYYYMMDD:YYYYMMDD format." },
      }, required: ["table_id", "tv"], additionalProperties: false } },
      det: { type: ["integer", "null"], minimum: 0, maximum: 2, default: 2 },
      tip: { type: "string", enum: ["A", "M", "AM"], default: "A", description: "INE response type: friendly, metadata, or both." },
    }, required: ["flow_id", "requests"], additionalProperties: false },
    annotations: { title: "Select data from multiple INE tables with filters", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
];

export const INE_MODULE = {
  integration: {
    id: "ine", name: "INE MCP oficial", status: "active",
    description: "Cinco herramientas de solo lectura que consultan el API oficial del INE. La secuencia explícita se guarda en D1 hasta 12 horas y se aísla por usuario autenticado.",
    source_url: "https://github.com/es-ine/mcp",
  },
  tools: INE_TOOL_DEFINITIONS.map((definition) => ({
    definition,
    async run(args, context) { return runTool(definition.name, args, context); },
  })),
};

