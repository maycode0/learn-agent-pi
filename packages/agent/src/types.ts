import type {
	Api,
	AssistantMessage,
	AssistantMessageEvent,
	AssistantMessageEventStream,
	ImageContent,
	JsonValue,
	Message,
	Model,
	SimpleStreamOptions,
	TextContent,
	Tool,
	ToolResultMessage,
	TranscriptContext,
	Usage,
} from "@earendil-works/pi-ai";
import type { Static } from "@earendil-works/pi-schema";

export type StreamFn = (
	model: Model<Api>,
	context: TranscriptContext,
	options?: SimpleStreamOptions,
) => AssistantMessageEventStream | Promise<AssistantMessageEventStream>;

export type ToolExecutionMode = "sequential" | "parallel"; // 个人理解注释：非原始代码注释：定义工具执行的模式，串行或并发，并发下按照原顺序放入message而不是完成顺序

export type QueueMode = "all" | "one-at-a-time"; // 个人理解注释：非原始代码注释：agent loop到达队列清空点时注入多少条用户消息到context上
/**
 * 个人理解注释：非原始代码注释
 * 队列清空点：
 * 1 loop入口
 * 2 工具执行完后
 * 3 一轮llm+toolcall结束后
 * 4 loop要结束的时候（非队列清空点，在同一个run里再发送一轮agent loop）
 */


export type AgentToolCall = Extract<AssistantMessage["content"][number], { type: "toolCall" }>;
/**
 * 个人理解注释，非原始代码注释：解耦技巧：AgentToolCall 的定义不依赖 ToolCallContent 这个具体名字，
 * 只要某个结构类型有type: "toolCall" 就算
 */


export interface BeforeToolCallResult {
	block?: boolean;
	reason?: string;
	terminate?: boolean;
}

export interface AfterToolCallResult {
	content?: (TextContent | ImageContent)[];
	details?: unknown;
	structuredContent?: JsonValue;
	isError?: boolean;
	usage?: Usage;
	terminate?: boolean;
}

export interface BeforeToolCallContext {
	assistantMessage: AssistantMessage;
	toolCall: AgentToolCall;
	args: unknown;
	context: AgentContext;
}

export interface AfterToolCallContext {
	assistantMessage: AssistantMessage;
	toolCall: AgentToolCall;
	args: unknown;
	result: AgentToolResult<any>;
	isError: boolean;
	context: AgentContext;
}

export interface AgentTurnContext {
	message: AssistantMessage;
	toolResults: ToolResultMessage[];
	context: AgentContext;
	newMessages: AgentMessage[];
}

export type AgentTurnDecision = { action: "continue" } | { action: "end" };


export type FinishTurn = (
	turn: AgentTurnContext,
	signal?: AbortSignal,
) => AgentTurnDecision | void | Promise<AgentTurnDecision | undefined> | Promise<void>;

export interface AgentLoopTurnUpdate {
	context?: AgentContext;
	messages?: AgentMessage[];
	model?: Model<any>;
	thinkingLevel?: ThinkingLevel;
}

export interface PrepareRequestContext {
	context: AgentContext;
	model: Model<any>;
	thinkingLevel: ThinkingLevel;
}

export type AgentRequestUpdate = Omit<AgentLoopTurnUpdate, "messages">;


export type PrepareRequest = (
	request: PrepareRequestContext,
	signal?: AbortSignal,
) => AgentRequestUpdate | void | Promise<AgentRequestUpdate | undefined> | Promise<void>;

export interface PrepareNextTurnContext extends AgentTurnContext {}

export interface AgentLoopConfig extends SimpleStreamOptions {
	model: Model<any>;
	convertToLlm: (messages: AgentMessage[]) => Message[] | Promise<Message[]>;
	transformContext?: (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentMessage[]>;

	getApiKey?: (provider: string) => Promise<string | undefined> | string | undefined;

	finishTurn?: FinishTurn;

	prepareRequest?: PrepareRequest;
	prepareNextTurn?: (
		context: PrepareNextTurnContext,
	) => AgentLoopTurnUpdate | undefined | Promise<AgentLoopTurnUpdate | undefined>;

	getSteeringMessages?: () => Promise<AgentMessage[]>;

	getFollowUpMessages?: () => Promise<AgentMessage[]>;

	toolExecution?: ToolExecutionMode;

	beforeToolCall?: (context: BeforeToolCallContext, signal?: AbortSignal) => Promise<BeforeToolCallResult | undefined>;

	afterToolCall?: (context: AfterToolCallContext, signal?: AbortSignal) => Promise<AfterToolCallResult | undefined>;
}

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";


export interface CustomAgentMessages {

}
export type AgentMessage = Message | CustomAgentMessages[keyof CustomAgentMessages];


export interface AgentState {

	readonly systemPrompt: string;
	model: Model<any>;
	thinkingLevel: ThinkingLevel;

	set tools(tools: AgentTool<any>[]);
	get tools(): AgentTool<any>[];

	set messages(messages: AgentMessage[]);
	get messages(): AgentMessage[];

	readonly isStreaming: boolean;
	readonly streamingMessage?: AgentMessage;
	readonly pendingToolCalls: ReadonlySet<string>;
	readonly errorMessage?: string;
}

export interface AgentToolResult<T = JsonValue | undefined> {
	content: (TextContent | ImageContent)[];
	details: T;

	structuredContent?: JsonValue;
	usage?: Usage;

	isError?: boolean;

	terminate?: boolean;
}

export interface AgentToolCallOutcome {
	toolCall: AgentToolCall;
	result: AgentToolResult<any>;
	isError: boolean;
	durationMs?: number;
}


export type AgentToolUpdateCallback<T = any> = (partialResult: AgentToolResult<T>) => void;

export type AgentToolParams<TParameters> = IsAny<TParameters> extends true ? any : Static<TParameters>;


type IsAny<T> = boolean extends (T extends never ? true : false) ? true : false;


export interface AgentTool<TParameters extends object = object, TDetails = any> extends Tool<TParameters> {
	label: string;

	prepareArguments?: (args: unknown) => AgentToolParams<TParameters>;

	outputSchema?: object;

	execute: (
		toolCallId: string,
		params: AgentToolParams<TParameters>,
		signal?: AbortSignal,
		onUpdate?: AgentToolUpdateCallback<TDetails>,
	) => Promise<AgentToolResult<TDetails>>;
	/** 恢复策略：当某个效果的持久意图已存在但结果未知时使用。 */
	replay?: "never" | "safe";
	executionMode?: ToolExecutionMode;
}

export interface AgentContext {
	messages: AgentMessage[];
	tools?: AgentTool<any>[];
}

export type AgentEvent =
	// Agent lifecycle
	// 代理生命周期
	| { type: "agent_start" }
	| { type: "agent_end"; messages: AgentMessage[] }
	// Turn lifecycle - a turn is one assistant response + any tool calls/results
	// 回合生命周期 —— 一个回合即一条助手响应及其工具调用/结果
	| { type: "turn_start" }
	| { type: "turn_end"; message: AgentMessage; toolResults: ToolResultMessage[] }
	// Message lifecycle - emitted for system, user, assistant, and toolResult messages
	// 消息生命周期 —— 对 system、user、assistant 与 toolResult 消息发出
	| { type: "message_start"; message: AgentMessage }
	// Only emitted for assistant messages during streaming
	// 仅在流式传输期间对助手消息发出
	| { type: "message_update"; message: AgentMessage; assistantMessageEvent: AssistantMessageEvent }
	| { type: "message_end"; message: AgentMessage }
	// Tool execution lifecycle
	// 工具执行生命周期
	| { type: "tool_execution_start"; toolCallId: string; toolName: string; args: any }
	| { type: "tool_execution_update"; toolCallId: string; toolName: string; args: any; partialResult: any }
	| {
			type: "tool_execution_end";
			toolCallId: string;
			toolName: string;
			result: any;
			isError: boolean;
			/** Milliseconds `execute()` took, measured with a monotonic clock; absent when the tool did not run. `execute()` 耗费的毫秒数，用单调时钟测量；工具未运行时缺省。 */
			durationMs?: number;
	  };
