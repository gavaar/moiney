/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accounts from "../accounts.js";
import type * as appRelease from "../appRelease.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as events from "../events.js";
import type * as financialOperations from "../financialOperations.js";
import type * as http from "../http.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_authRateLimits from "../lib/authRateLimits.js";
import type * as lib_constants from "../lib/constants.js";
import type * as lib_events_allocation from "../lib/events/allocation.js";
import type * as lib_events_corrections from "../lib/events/corrections.js";
import type * as lib_events_financial from "../lib/events/financial.js";
import type * as lib_events_financialSnapshot from "../lib/events/financialSnapshot.js";
import type * as lib_events_lifecycle from "../lib/events/lifecycle.js";
import type * as lib_events_persistence from "../lib/events/persistence.js";
import type * as lib_events_settlement from "../lib/events/settlement.js";
import type * as lib_events_validators from "../lib/events/validators.js";
import type * as lib_historyValidation from "../lib/historyValidation.js";
import type * as lib_jwt from "../lib/jwt.js";
import type * as lib_jwtPublic from "../lib/jwtPublic.js";
import type * as lib_monthlyCapture from "../lib/monthlyCapture.js";
import type * as lib_password from "../lib/password.js";
import type * as lib_pipeHistory from "../lib/pipeHistory.js";
import type * as lib_pipes_contingency from "../lib/pipes/contingency.js";
import type * as lib_pipes_cron from "../lib/pipes/cron.js";
import type * as lib_pipes_delete_contracts from "../lib/pipes/delete/contracts.js";
import type * as lib_pipes_delete_eventTraversal from "../lib/pipes/delete/eventTraversal.js";
import type * as lib_pipes_delete_index from "../lib/pipes/delete/index.js";
import type * as lib_pipes_delete_operations from "../lib/pipes/delete/operations.js";
import type * as lib_pipes_delete_plan from "../lib/pipes/delete/plan.js";
import type * as lib_pipes_delete_transactionDisposition from "../lib/pipes/delete/transactionDisposition.js";
import type * as lib_pipes_fundingMode from "../lib/pipes/fundingMode.js";
import type * as lib_pipes_index from "../lib/pipes/index.js";
import type * as lib_pipes_operations from "../lib/pipes/operations.js";
import type * as lib_pipes_pipes from "../lib/pipes/pipes.js";
import type * as lib_pipes_ruleConfig from "../lib/pipes/ruleConfig.js";
import type * as lib_pipes_selfDestruct from "../lib/pipes/selfDestruct.js";
import type * as lib_pipes_selfDestructCorrection from "../lib/pipes/selfDestructCorrection.js";
import type * as lib_pipes_settlementPlan from "../lib/pipes/settlementPlan.js";
import type * as lib_pipes_snapshot from "../lib/pipes/snapshot.js";
import type * as lib_transactions from "../lib/transactions.js";
import type * as lib_transactions_operations from "../lib/transactions/operations.js";
import type * as lib_usernames from "../lib/usernames.js";
import type * as migrations from "../migrations.js";
import type * as monthlySpendingStats from "../monthlySpendingStats.js";
import type * as operationCorrections from "../operationCorrections.js";
import type * as pipes from "../pipes.js";
import type * as profile from "../profile.js";
import type * as sessions from "../sessions.js";
import type * as transactions from "../transactions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accounts: typeof accounts;
  appRelease: typeof appRelease;
  auth: typeof auth;
  crons: typeof crons;
  events: typeof events;
  financialOperations: typeof financialOperations;
  http: typeof http;
  "lib/auth": typeof lib_auth;
  "lib/authRateLimits": typeof lib_authRateLimits;
  "lib/constants": typeof lib_constants;
  "lib/events/allocation": typeof lib_events_allocation;
  "lib/events/corrections": typeof lib_events_corrections;
  "lib/events/financial": typeof lib_events_financial;
  "lib/events/financialSnapshot": typeof lib_events_financialSnapshot;
  "lib/events/lifecycle": typeof lib_events_lifecycle;
  "lib/events/persistence": typeof lib_events_persistence;
  "lib/events/settlement": typeof lib_events_settlement;
  "lib/events/validators": typeof lib_events_validators;
  "lib/historyValidation": typeof lib_historyValidation;
  "lib/jwt": typeof lib_jwt;
  "lib/jwtPublic": typeof lib_jwtPublic;
  "lib/monthlyCapture": typeof lib_monthlyCapture;
  "lib/password": typeof lib_password;
  "lib/pipeHistory": typeof lib_pipeHistory;
  "lib/pipes/contingency": typeof lib_pipes_contingency;
  "lib/pipes/cron": typeof lib_pipes_cron;
  "lib/pipes/delete/contracts": typeof lib_pipes_delete_contracts;
  "lib/pipes/delete/eventTraversal": typeof lib_pipes_delete_eventTraversal;
  "lib/pipes/delete/index": typeof lib_pipes_delete_index;
  "lib/pipes/delete/operations": typeof lib_pipes_delete_operations;
  "lib/pipes/delete/plan": typeof lib_pipes_delete_plan;
  "lib/pipes/delete/transactionDisposition": typeof lib_pipes_delete_transactionDisposition;
  "lib/pipes/fundingMode": typeof lib_pipes_fundingMode;
  "lib/pipes/index": typeof lib_pipes_index;
  "lib/pipes/operations": typeof lib_pipes_operations;
  "lib/pipes/pipes": typeof lib_pipes_pipes;
  "lib/pipes/ruleConfig": typeof lib_pipes_ruleConfig;
  "lib/pipes/selfDestruct": typeof lib_pipes_selfDestruct;
  "lib/pipes/selfDestructCorrection": typeof lib_pipes_selfDestructCorrection;
  "lib/pipes/settlementPlan": typeof lib_pipes_settlementPlan;
  "lib/pipes/snapshot": typeof lib_pipes_snapshot;
  "lib/transactions": typeof lib_transactions;
  "lib/transactions/operations": typeof lib_transactions_operations;
  "lib/usernames": typeof lib_usernames;
  migrations: typeof migrations;
  monthlySpendingStats: typeof monthlySpendingStats;
  operationCorrections: typeof operationCorrections;
  pipes: typeof pipes;
  profile: typeof profile;
  sessions: typeof sessions;
  transactions: typeof transactions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
