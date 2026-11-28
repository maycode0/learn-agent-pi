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

/**
 * Stream function used by the agent loop. `Models.streamSimple` satisfies
 * this shape.
 * 代理循环使用的流式请求函数。`Models.streamSimple` 满足此签名。
 *
 * The loop passes a normalized transcript: the system prompt and tool
 * declarations are carried by the transcript's system messages, never by
 * `context.systemPrompt` or `context.tools`.
 * 循环传入的是归一化后的对话记录：系统提示词与工具声明由记录中的系统消息携带，
 * 绝不通过 `context.systemPrompt` 或 `context.tools` 传递。
 *
 * Contract:
 * 契约：
 * - Must not throw or return a rejected promise for request/model/runtime failures.
 *   对于请求/模型/运行时失败，不得抛出异常，也不得返回被拒绝的 Promise。
 * - Must return an AssistantMessageEventStream.
 *   必须返回一个 AssistantMessageEventStream。
 * - Failures must be encoded in the returned stream via protocol events and a
 *   final AssistantMessage with stopReason "error" or "aborted" and errorMessage.
 *   失败必须编码进返回的流中：以协议事件表达，并以一条 stopReason 为 "error" 或
 *   "aborted"、附带 errorMessage 的最终 AssistantMessage 收尾。
 */
export type StreamFn = (
	model: Model<Api>,
	context: TranscriptContext,
	options?: SimpleStreamOptions,
) => AssistantMessageEventStream | Promise<AssistantMessageEventStream>;

export type ToolExecutionMode = "sequential" | "parallel"; // 个人理解注释：非原始代码注释：定义工具执行的模式，串行或并发，并发下按照原顺序放入message而不是完成顺序

/**
 * Controls how many queued user messages are injected when the agent loop reaches a queue drain point.
 * 控制代理循环到达队列清空点时，注入多少条排队的用户消息。
 *
 * - "all": drain and inject every queued message at that point.
 *   全部：清空并注入该时点的所有排队消息。
 * - "one-at-a-time": drain and inject only the oldest queued message, leaving the rest queued for later drain points.
 *   逐条：只清空并注入最旧的一条排队消息，其余留待之后的清空点再处理。
 */
export type QueueMode = "all" | "one-at-a-time"; // 个人理解注释：非原始代码注释：agent loop到达队列清空点时注入多少条用户消息到context上
/**
 * 个人理解注释：非原始代码注释
 * 队列清空点：
 * 1 loop入口
 * 2 工具执行完后
 * 3 一轮llm+toolcall结束后
 * 4 loop要结束的时候（非队列清空点，在同一个run里再发送一轮agent loop）
 */


/** A single tool call content block emitted by an assistant message. 助手消息发出的单个工具调用内容块。 */
export type AgentToolCall = Extract<AssistantMessage["content"][number], { type: "toolCall" }>;
// 个人理解注释，非原始代码注释：解耦技巧：AgentToolCall 的定义不依赖 ToolCallContent 这个具体名字，只要某个结构类型有type: "toolCall" 就算

/**
 * Result returned from `beforeToolCall`.
 * `beforeToolCall` 返回的结果。
 *
 * Returning `{ block: true }` prevents the tool from executing. The loop emits an error tool result instead.
 * 返回 `{ block: true }` 会阻止该工具执行，循环会转而发出一条错误的工具结果。
 * `reason` becomes the text shown in that error result. If omitted, a default blocked message is used.
 * `reason` 会成为该错误结果中显示的文本；若省略，则使用默认的阻止消息。
 */
export interface BeforeToolCallResult {
	block?: boolean;
	reason?: string;
	/**
	 * Hint that the agent should stop after the current tool batch when this call is blocked.
	 * Early termination only happens when every finalized tool result in the batch sets this to true.
	 * 提示：当此调用被阻止时，代理应在当前工具批次之后停止。
	 * 只有当批次中每个已收尾的工具结果都将此项设为 true 时，才会提前终止。
	 */
	terminate?: boolean;
}

/**
 * Partial override returned from `afterToolCall`.
 * `afterToolCall` 返回的部分覆盖值。
 *
 * Merge semantics are field-by-field:
 * 合并语义逐字段进行：
 * - `content`: if provided, replaces the tool result content array in full
 *   `content`：若提供，则完整替换工具结果的内容数组
 * - `details`: if provided, replaces the tool result details value in full
 *   `details`：若提供，则完整替换工具结果的 details 值
 * - `isError`: if provided, replaces the tool result error flag
 *   `isError`：若提供，则替换工具结果的错误标志
 * - `usage`: if provided, replaces the tool result usage
 *   `usage`：若提供，则替换工具结果的用量数据
 * - `terminate`: if provided, replaces the early-termination hint
 *   `terminate`：若提供，则替换提前终止提示
 * - `structuredContent`: if provided, replaces the structured content. If `content` is provided
 *   without it, the structured content is dropped, because it may no longer match the content.
 *   Return it along with `content` to keep it.
 *   `structuredContent`：若提供，则替换结构化内容。若只提供 `content` 而未提供它，
 *   结构化内容会被丢弃，因为它可能不再与 content 匹配。要保留它，请与 `content` 一同返回。
 *
 * Other omitted fields keep the original executed tool result values.
 * 其余省略的字段保持原执行结果中的值。
 * There is no deep merge for `content`, `details`, or `usage`.
 * `content`、`details`、`usage` 不做深度合并。
 */
export interface AfterToolCallResult {
	content?: (TextContent | ImageContent)[];
	details?: unknown;
	structuredContent?: JsonValue;
	isError?: boolean;
	/** Usage from the final tool execution itself, if available. Not used for main LLM context accounting. 若可用，为最终工具执行本身的用量数据，不计入主 LLM 上下文的用量核算。 */
	usage?: Usage;
	/**
	 * Hint that the agent should stop after the current tool batch.
	 * Early termination only happens when every finalized tool result in the batch sets this to true.
	 * 提示代理在当前工具批次之后停止。
	 * 只有当批次中每个已收尾的工具结果都将此项设为 true 时，才会提前终止。
	 */
	terminate?: boolean;
}

/** Context passed to `beforeToolCall`. 传给 `beforeToolCall` 的上下文。 */
export interface BeforeToolCallContext {
	/** The assistant message that requested the tool call. 请求该工具调用的助手消息。 */
	assistantMessage: AssistantMessage;
	/** The raw tool call block from `assistantMessage.content`. `assistantMessage.content` 中的原始工具调用块。 */
	toolCall: AgentToolCall;
	/** Validated tool arguments for the target tool schema. 按目标工具 schema 校验后的工具参数。 */
	args: unknown;
	/** Current agent context at the time the tool call is prepared. 准备该工具调用时的当前代理上下文。 */
	context: AgentContext;
}

/** Context passed to `afterToolCall`. 传给 `afterToolCall` 的上下文。 */
export interface AfterToolCallContext {
	/** The assistant message that requested the tool call. 请求该工具调用的助手消息。 */
	assistantMessage: AssistantMessage;
	/** The raw tool call block from `assistantMessage.content`. `assistantMessage.content` 中的原始工具调用块。 */
	toolCall: AgentToolCall;
	/** Validated tool arguments for the target tool schema. 按目标工具 schema 校验后的工具参数。 */
	args: unknown;
	/** The executed tool result before any `afterToolCall` overrides are applied. 应用任何 `afterToolCall` 覆盖之前的已执行工具结果。 */
	result: AgentToolResult<any>;
	/** Whether the executed tool result is currently treated as an error. 当前该执行结果是否被视为错误。 */
	isError: boolean;
	/** Current agent context at the time the tool call is finalized. 收尾该工具调用时的当前代理上下文。 */
	context: AgentContext;
}

/** Context passed to completed-turn callbacks. 传给回合完成回调的上下文。 */
export interface AgentTurnContext {
	/** The assistant message that completed the turn. 完成该回合的助手消息。 */
	message: AssistantMessage;
	/** Tool result messages emitted for the completed turn. 为已完成的回合发出的工具结果消息。 */
	toolResults: ToolResultMessage[];
	/** Current agent context after the turn's assistant message and tool results have been appended. 追加该回合的助手消息与工具结果之后的当前代理上下文。 */
	context: AgentContext;
	/**
	 * Messages that this loop invocation will return if it exits at this point. Prompt runs include the initial prompt messages; continuation runs do not include pre-existing context messages.
	 * 若循环在此时退出，本次循环调用将返回的消息。提示词运行包含初始提示消息；续跑运行不包含已存在的上下文消息。
	 */
	newMessages: AgentMessage[];
}

/** Decision returned by {@link FinishTurn}. Returning undefined preserves normal scheduling. {@link FinishTurn} 返回的决策。返回 undefined 保持正常调度。 */
export type AgentTurnDecision = { action: "continue" } | { action: "end" };

/**
 * Called after a completed assistant turn and all of its tool-result messages, but before `turn_end`.
 * 在一个助手回合及其全部工具结果消息完成之后、`turn_end` 之前调用。
 * On a normal turn, `{ action: "continue" }` ensures one next provider request. Tool-result, steering, or
 * follow-up scheduling can satisfy that request and adds no extra request; otherwise the loop continues once
 * with the current context. Error and aborted responses remain hard exits.
 * 正常回合中，`{ action: "continue" }` 确保发起下一次提供方请求。工具结果、转向或后续消息的调度
 * 可以满足该请求而不增加额外请求；否则循环会以当前上下文继续一次。错误与中止的响应仍然强制退出。
 */
export type FinishTurn = (
	turn: AgentTurnContext,
	signal?: AbortSignal,
) => AgentTurnDecision | void | Promise<AgentTurnDecision | undefined> | Promise<void>;

/** Replacement runtime state used by the agent loop before starting another provider request. 代理循环在发起下一次提供方请求前使用的替换运行时状态。 */
export interface AgentLoopTurnUpdate {
	/** Context for the next provider request. 下一次提供方请求的上下文。 */
	context?: AgentContext;
	/** Messages to append before the next provider request, with normal lifecycle events. 在下一次提供方请求前追加的消息，附带正常的生命周期事件。 */
	messages?: AgentMessage[];
	/** Model for the next provider request. 下一次提供方请求使用的模型。 */
	model?: Model<any>;
	/** Thinking level for the next provider request. 下一次提供方请求的思考级别。 */
	thinkingLevel?: ThinkingLevel;
}

/** Runtime state available immediately before a conversational provider request. 对话式提供方请求发起前一刻可用的运行时状态。 */
export interface PrepareRequestContext {
	context: AgentContext;
	model: Model<any>;
	thinkingLevel: ThinkingLevel;
}

/** Replacement runtime state for the provider request being prepared. 正在准备的提供方请求的替换运行时状态。 */
export type AgentRequestUpdate = Omit<AgentLoopTurnUpdate, "messages">;

/**
 * Called immediately before every conversational provider request, including the first.
 * Pending messages have already been appended and emitted when this callback runs.
 * 在每个对话式提供方请求（包括第一个）发起前一刻调用。
 * 该回调运行时，待处理消息已完成追加并发出。
 */
export type PrepareRequest = (
	request: PrepareRequestContext,
	signal?: AbortSignal,
) => AgentRequestUpdate | void | Promise<AgentRequestUpdate | undefined> | Promise<void>;

export interface PrepareNextTurnContext extends AgentTurnContext {}

export interface AgentLoopConfig extends SimpleStreamOptions {
	model: Model<any>;

	/**
	 * Converts AgentMessage[] to LLM-compatible Message[] before each LLM call.
	 * 在每次 LLM 调用前，将 AgentMessage[] 转换为 LLM 兼容的 Message[]。
	 *
	 * Each AgentMessage must be converted to a SystemMessage, UserMessage, AssistantMessage, or ToolResultMessage
	 * that the LLM can understand. AgentMessages that cannot be converted (e.g., UI-only notifications,
	 * status messages) should be filtered out.
	 * 每条 AgentMessage 都必须转换为 LLM 能理解的 SystemMessage、UserMessage、AssistantMessage
	 * 或 ToolResultMessage。无法转换的 AgentMessage（例如仅用于 UI 的通知、状态消息）应被过滤掉。
	 *
	 * Contract: must not throw or reject. Return a safe fallback value instead.
	 * Throwing interrupts the low-level agent loop without producing a normal event sequence.
	 * 契约：不得抛出异常或返回被拒绝的 Promise，而应返回安全的回退值。
	 * 抛出异常会中断底层代理循环，且不会产生正常的事件序列。
	 *
	 * @example
	 * ```typescript
	 * convertToLlm: (messages) => messages.flatMap(m => {
	 *   if (m.role === "custom") {
	 *     // Convert custom message to user message
	 *     // 将自定义消息转换为用户消息
	 *     return [{ role: "user", content: m.content, timestamp: m.timestamp }];
	 *   }
	 *   if (m.role === "notification") {
	 *     // Filter out UI-only messages
	 *     // 过滤掉仅用于 UI 的消息
	 *     return [];
	 *   }
	 *   // Pass through standard LLM messages
	 *   // 原样传递标准 LLM 消息
	 *   return [m];
	 * })
	 * ```
	 */
	convertToLlm: (messages: AgentMessage[]) => Message[] | Promise<Message[]>;

	/**
	 * Optional transform applied to the context before `convertToLlm`.
	 * 可选的转换，在 `convertToLlm` 之前应用于上下文。
	 *
	 * Use this for operations that work at the AgentMessage level:
	 * 用于在 AgentMessage 层面进行的操作：
	 * - Context window management (pruning old messages)
	 *   上下文窗口管理（裁剪旧消息）
	 * - Injecting context from external sources
	 *   注入来自外部来源的上下文
	 *
	 * Contract: must not throw or reject. Return the original messages or another
	 * safe fallback value instead.
	 * 契约：不得抛出异常或返回被拒绝的 Promise，而应返回原始消息或其他安全的回退值。
	 *
	 * @example
	 * ```typescript
	 * transformContext: async (messages) => {
	 *   if (estimateTokens(messages) > MAX_TOKENS) {
	 *     return pruneOldMessages(messages);
	 *   }
	 *   return messages;
	 * }
	 * ```
	 */
	transformContext?: (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentMessage[]>;

	/**
	 * Resolves an API key dynamically for each LLM call.
	 * 为每次 LLM 调用动态解析 API 密钥。
	 *
	 * Useful for short-lived OAuth tokens (e.g., GitHub Copilot) that may expire
	 * during long-running tool execution phases.
	 * 适用于可能在长时间工具执行阶段过期的短期 OAuth 令牌（例如 GitHub Copilot）。
	 *
	 * Contract: must not throw or reject. Return undefined when no key is available.
	 * 契约：不得抛出异常或返回被拒绝的 Promise。无可用密钥时返回 undefined。
	 */
	getApiKey?: (provider: string) => Promise<string | undefined> | string | undefined;

	/**
	 * Called after the assistant message and all tool-result messages have been emitted, immediately before `turn_end`.
	 * 在助手消息与全部工具结果消息发出之后、`turn_end` 之前一刻调用。
	 * `{ action: "end" }` ends the run without polling queues or preparing another request.
	 * `{ action: "end" }` 结束运行：既不轮询队列，也不准备下一次请求。
	 * On a normal turn, `{ action: "continue" }` ensures one next provider request. Tool-result, steering, or
	 * follow-up scheduling can satisfy that request and adds no extra request; otherwise the loop continues once
	 * with the current context. Returning undefined preserves normal scheduling. Error and aborted responses remain
	 * hard exits.
	 * 正常回合中，`{ action: "continue" }` 确保发起下一次提供方请求。工具结果、转向或后续消息的调度
	 * 可以满足该请求而不增加额外请求；否则循环会以当前上下文继续一次。返回 undefined 保持正常调度。
	 * 错误与中止的响应仍然强制退出。
	 */
	finishTurn?: FinishTurn;

	/**
	 * Called immediately before every conversational provider request, including the first.
	 * Pending messages have already been appended. The returned context, model, and thinking level
	 * replace the runtime values for this and later requests in the run. This hook does not poll queues.
	 * 在每个对话式提供方请求（包括第一个）发起前一刻调用。此时待处理消息已完成追加。
	 * 返回的上下文、模型与思考级别会替换本次运行中本次及后续请求的运行时值。该钩子不轮询队列。
	 */
	prepareRequest?: PrepareRequest;

	/**
	 * Called after `turn_end` when the loop will continue, immediately before the next turn starts.
	 * Return replacement context/model/thinking state or messages to append to affect that turn.
	 * Return undefined to keep using the current context/config.
	 * 在循环将继续时的 `turn_end` 之后、下一回合开始前一刻调用。
	 * 返回替换的上下文/模型/思考状态或要追加的消息，即可影响该回合。
	 * 返回 undefined 则继续使用当前的上下文/配置。
	 */
	prepareNextTurn?: (
		context: PrepareNextTurnContext,
	) => AgentLoopTurnUpdate | undefined | Promise<AgentLoopTurnUpdate | undefined>;

	/**
	 * Returns steering messages to inject into the conversation mid-run.
	 * 返回要在运行中途注入会话的转向（steering）消息。
	 *
	 * Called after the current assistant turn finishes executing its tool calls, unless `finishTurn` ends the run.
	 * If messages are returned, they are added to the context before the next LLM call.
	 * Tool calls from the current assistant message are not skipped.
	 * 在当前助手回合执行完其工具调用之后调用，除非 `finishTurn` 已结束运行。
	 * 若返回消息，它们会在下一次 LLM 调用之前加入上下文。
	 * 当前助手消息中的工具调用不会被跳过。
	 *
	 * Use this for "steering" the agent while it's working.
	 * 用于在代理工作时对其进行“转向”。
	 *
	 * Contract: must not throw or reject. Return [] when no steering messages are available.
	 * 契约：不得抛出异常或返回被拒绝的 Promise。无转向消息时返回 []。
	 */
	getSteeringMessages?: () => Promise<AgentMessage[]>;

	/**
	 * Returns follow-up messages to process after the agent would otherwise stop.
	 * 返回在代理本应停止之后再处理的后续（follow-up）消息。
	 *
	 * Called when the agent has no more tool calls and no steering messages.
	 * If messages are returned, they're added to the context and the agent
	 * continues with another turn.
	 * 在代理没有更多工具调用且没有转向消息时调用。
	 * 若返回消息，它们会被加入上下文，代理继续执行另一个回合。
	 *
	 * Use this for follow-up messages that should wait until the agent finishes.
	 * 用于应等到代理完成后再处理的后续消息。
	 *
	 * Contract: must not throw or reject. Return [] when no follow-up messages are available.
	 * 契约：不得抛出异常或返回被拒绝的 Promise。无后续消息时返回 []。
	 */
	getFollowUpMessages?: () => Promise<AgentMessage[]>;

	/**
	 * Tool execution mode.
	 * 工具执行模式。
	 * - "sequential": execute tool calls one by one
	 *   串行：逐个执行工具调用
	 * - "parallel": preflight tool calls sequentially, then execute allowed tools concurrently;
	 *   emit `tool_execution_end` in tool completion order after each tool is finalized,
	 *   then emit tool-result message artifacts later in assistant source order
	 *   并行：先按顺序预检各工具调用，再并发执行允许的工具；每个工具收尾后按完成顺序
	 *   发出 `tool_execution_end`，工具结果消息产物随后按助手消息中的原始顺序发出
	 *
	 * Default: "parallel"
	 * 默认值："parallel"
	 */
	toolExecution?: ToolExecutionMode;

	/**
	 * Called before a tool is executed, after arguments have been validated.
	 * 在工具执行之前、参数校验之后调用。
	 *
	 * Return `{ block: true }` to prevent execution. The loop emits an error tool result instead.
	 * A blocked result can also set `terminate: true` to participate in the batch early-termination rule.
	 * The hook receives the agent abort signal and is responsible for honoring it.
	 * 返回 `{ block: true }` 可阻止执行，循环会转而发出一条错误的工具结果。
	 * 被阻止的结果还可以设置 `terminate: true`，以参与批次提前终止规则。
	 * 该钩子会收到代理的中止信号，并负责响应它。
	 */
	beforeToolCall?: (context: BeforeToolCallContext, signal?: AbortSignal) => Promise<BeforeToolCallResult | undefined>;

	/**
	 * Called after a tool finishes executing, before `tool_execution_end` and tool-result message events are emitted.
	 * 在工具执行完成之后、`tool_execution_end` 与工具结果消息事件发出之前调用。
	 *
	 * Return an `AfterToolCallResult` to override parts of the executed tool result:
	 * 返回 `AfterToolCallResult` 可覆盖已执行工具结果的部分字段：
	 * - `content` replaces the full content array
	 *   `content` 完整替换内容数组
	 * - `details` replaces the full details payload
	 *   `details` 完整替换 details 载荷
	 * - `isError` replaces the error flag
	 *   `isError` 替换错误标志
	 * - `usage` replaces the tool result usage
	 *   `usage` 替换工具结果用量
	 * - `terminate` replaces the early-termination hint
	 *   `terminate` 替换提前终止提示
	 *
	 * Any omitted fields keep their original values. No deep merge is performed.
	 * The hook receives the agent abort signal and is responsible for honoring it.
	 * 省略的字段保持原值，不做深度合并。
	 * 该钩子会收到代理的中止信号，并负责响应它。
	 */
	afterToolCall?: (context: AfterToolCallContext, signal?: AbortSignal) => Promise<AfterToolCallResult | undefined>;
}

/**
 * Thinking/reasoning level for models that support it.
 * 支持思考/推理的模型所使用的级别。
 * Note: "xhigh" and "max" are only supported by selected model families. Use model
 * thinking-level metadata from @earendil-works/pi-ai to detect support for a concrete model.
 * 注意："xhigh" 与 "max" 仅被部分模型家族支持。请使用 @earendil-works/pi-ai 中的
 * 模型思考级别元数据来判断具体模型是否支持。
 */
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/**
 * Extensible interface for custom app messages.
 * 可扩展的应用自定义消息接口。
 * Apps can extend via declaration merging:
 * 应用可通过声明合并（declaration merging）来扩展：
 *
 * @example
 * ```typescript
 * declare module "@mariozechner/agent" {
 *   interface CustomAgentMessages {
 *     artifact: ArtifactMessage;
 *     notification: NotificationMessage;
 *   }
 * }
 * ```
 */
export interface CustomAgentMessages {
	// Empty by default - apps extend via declaration merging
	// 默认为空 —— 应用通过声明合并来扩展
}

/**
 * AgentMessage: Union of LLM messages + custom messages.
 * AgentMessage：LLM 消息与自定义消息的联合类型。
 * This abstraction allows apps to add custom message types while maintaining
 * type safety and compatibility with the base LLM messages.
 * 这一抽象让应用能在保持类型安全、并与基础 LLM 消息兼容的前提下，添加自定义消息类型。
 */
export type AgentMessage = Message | CustomAgentMessages[keyof CustomAgentMessages];

/**
 * Public agent state.
 * 代理的公开状态。
 * `tools` and `messages` use accessor properties so implementations can copy
 * assigned arrays before storing them.
 * `tools` 与 `messages` 使用访问器属性，以便实现可以在存储前复制被赋值的数组。
 */
export interface AgentState {
	/**
	 * Current system prompt, replayed from the transcript's system messages.
	 * 当前系统提示词，由对话记录中的系统消息重放而来。
	 *
	 * Read-only: to change the prompt, append a system message with `content` or `sections`.
	 * In `initialState`, this seeds the leading system message.
	 * 只读：要修改提示词，请追加一条带 `content` 或 `sections` 的系统消息。
	 * 在 `initialState` 中，它会作为首个系统消息的初始内容。
	 */
	readonly systemPrompt: string;
	/** Active model used for future turns. 后续回合使用的当前模型。 */
	model: Model<any>;
	/** Requested reasoning level for future turns. 后续回合请求的推理级别。 */
	thinkingLevel: ThinkingLevel;
	/**
	 * Executable tools. Assigning a new array copies the top-level array.
	 * 可执行的工具。赋新数组时会复制顶层数组。
	 *
	 * Differences from the tools declared in the transcript are announced to the model
	 * with a system message before the next request.
	 * 与对话记录中所声明工具的差异，会在下一次请求前通过一条系统消息告知模型。
	 */
	set tools(tools: AgentTool<any>[]);
	get tools(): AgentTool<any>[];
	/**
	 * Conversation transcript. Assigning a new array copies the top-level array.
	 * 对话记录。赋新数组时会复制顶层数组。
	 *
	 * System messages in the transcript carry the prompt and tool declarations.
	 * 记录中的系统消息承载提示词与工具声明。
	 */
	set messages(messages: AgentMessage[]);
	get messages(): AgentMessage[];
	/**
	 * True while the agent is processing a prompt or continuation.
	 * 代理正在处理提示或续跑时为 true。
	 *
	 * This remains true until awaited `agent_end` listeners settle.
	 * 它会保持 true，直到被 await 的 `agent_end` 监听器全部完成。
	 */
	readonly isStreaming: boolean;
	/** Partial assistant message for the current streamed response, if any. 当前流式响应的部分助手消息（若有）。 */
	readonly streamingMessage?: AgentMessage;
	/** Tool call ids currently executing. 当前正在执行的工具调用 id。 */
	readonly pendingToolCalls: ReadonlySet<string>;
	/** Error message from the most recent failed or aborted assistant turn, if any. 最近一次失败或中止的助手回合的错误消息（若有）。 */
	readonly errorMessage?: string;
}

/** Final or partial result produced by a tool. 工具产生的最终或部分结果。 */
export interface AgentToolResult<T = JsonValue | undefined> {
	/** Text or image content returned to the model. 返回给模型的文本或图像内容。 */
	content: (TextContent | ImageContent)[];
	/** Arbitrary structured details for logs or UI rendering. 供日志或 UI 渲染使用的任意结构化细节。 */
	details: T;
	/**
	 * Machine-readable result matching the tool's `outputSchema`, for programmatic callers. Not sent
	 * to the model; `content` remains the model-facing result.
	 * 与工具 `outputSchema` 匹配的机器可读结果，供程序化调用方使用。不会发送给模型；
	 * 面向模型的结果仍是 `content`。
	 */
	structuredContent?: JsonValue;
	/** Usage from the final tool execution itself, if available. Not used for main LLM context accounting. 若可用，为最终工具执行本身的用量数据，不计入主 LLM 上下文的用量核算。 */
	usage?: Usage;
	/**
	 * Report a failure without throwing. The model sees `content` as an error result, like a thrown
	 * error, but `details` and `structuredContent` are kept for the UI and programmatic callers.
	 * 不抛出异常地报告失败。模型会将 `content` 视为错误结果（如同抛出的错误一样），
	 * 但 `details` 与 `structuredContent` 会保留给 UI 与程序化调用方。
	 */
	isError?: boolean;
	/**
	 * Hint that the agent should stop after the current tool batch.
	 * Early termination only happens when every finalized tool result in the batch sets this to true.
	 * 提示代理在当前工具批次之后停止。
	 * 只有当批次中每个已收尾的工具结果都将此项设为 true 时，才会提前终止。
	 */
	terminate?: boolean;
}

/** Final outcome of a tool call after hooks ran. 钩子运行之后工具调用的最终结果。 */
export interface AgentToolCallOutcome {
	toolCall: AgentToolCall;
	result: AgentToolResult<any>;
	isError: boolean;
	/** Milliseconds `execute()` took, measured with a monotonic clock; absent when the tool did not run. `execute()` 耗费的毫秒数，用单调时钟测量；工具未运行时缺省。 */
	durationMs?: number;
}

/**
 * Callback used by tools to stream partial execution updates.
 * 工具用于流出部分执行更新的回调。
 *
 * The callback is scoped to the current `execute()` invocation. Calls made after
 * the tool promise settles are ignored.
 * 该回调的作用域仅限当前这次 `execute()` 调用。工具 Promise 结算之后的调用会被忽略。
 */
export type AgentToolUpdateCallback<T = any> = (partialResult: AgentToolResult<T>) => void;

/**
 * The arguments type of a tool with parameter schema `TParameters`: pi-schema's `Static<TParameters>` (the builders'
 * type, TypeBox's for the common TypeBox kinds, else `unknown`), and `any` for `AgentTool<any>`.
 * 参数 schema 为 `TParameters` 的工具，其参数类型为：pi-schema 的 `Static<TParameters>`
 * （构建器的类型；常见 TypeBox 种类为 TypeBox 的类型，其余为 `unknown`），而对 `AgentTool<any>` 则为 `any`。
 */
export type AgentToolParams<TParameters> = IsAny<TParameters> extends true ? any : Static<TParameters>;

// `0 extends 1 & T` is resolved too early for a `T` constrained to `object`; this form waits for the argument.
// 对于约束为 `object` 的 `T`，`0 extends 1 & T` 会被过早求值；此写法会等到实参就绪后再求值。
type IsAny<T> = boolean extends (T extends never ? true : false) ? true : false;

/**
 * 代理运行时使用的工具定义。`parameters` 为任意 JSON Schema 对象；`execute` 收到的参数类型见
 * {@link AgentToolParams}。
 */
export interface AgentTool<TParameters extends object = object, TDetails = any> extends Tool<TParameters> {
	/** Human-readable label for UI display. 供 UI 显示的人类可读标签。 */
	label: string;
	/**
	 * 可选的兼容垫片，在 schema 校验之前处理原始的工具调用参数。必须返回一个符合 `TParameters` 的对象。
	 */
	prepareArguments?: (args: unknown) => AgentToolParams<TParameters>;
	/**
	 * 成功结果中 `structuredContent` 的 JSON Schema。声明了它的工具应始终设置 `structuredContent`。
	 */
	outputSchema?: object;
	/**
	 * 执行工具调用。失败时抛出异常，或返回带 `isError: true` 的结果；不要只在 `content` 中描述失败。
	 */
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

/** Context snapshot passed into the low-level agent loop. 传入底层代理循环的上下文快照。 */
export interface AgentContext {
	/** Transcript visible to the model. 对模型可见的对话记录。 */
	messages: AgentMessage[];
	/** Tools available for execution in this run. 本次运行中可执行的工具。 */
	tools?: AgentTool<any>[];
}

/**
 * Events emitted by the Agent for UI updates.
 * Agent 为 UI 更新而发出的事件。
 *
 * `agent_end` is the last event emitted for a run, but awaited `Agent.subscribe()`
 * listeners for that event are still part of run settlement. The agent becomes
 * idle only after those listeners finish.
 * `agent_end` 是一次运行发出的最后一个事件，但被 await 的 `Agent.subscribe()` 中该事件的
 * 监听器仍属于运行结算的一部分。只有这些监听器完成后，代理才进入空闲状态。
 */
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
