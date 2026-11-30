// The client, for a tool that builds through an agent (BuffCore's `ape build ios --builder mac`).
// `AgentError` means the job couldn't run; a job that ran answers its state.
export { type AgentAddress, AgentError, buildOnAgent, type JobView } from './client.ts';
export type { Engine, JobInput } from './params.ts';
