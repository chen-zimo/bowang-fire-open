export type AiIssueCode =
  | "quota_exhausted"
  | "rate_limited"
  | "invalid_key"
  | "not_configured"
  | "request_failed"
  | "provider_unavailable"
  | "invalid_response";

export type AiServiceIssue = {
  code: AiIssueCode;
  title: string;
  message: string;
  action: string;
  retryable: boolean;
};

export function configuredDeepSeekKey() {
  return process.env.BOWANG_ENABLE_AI === "1" ? process.env.DEEPSEEK_API_KEY : undefined;
}

export function issueForDeepSeekStatus(status: number): AiServiceIssue {
  if (status === 402) {
    return {
      code: "quota_exhausted",
      title: "DeepSeek API 余额不足",
      message:
        "AI 暂时无法继续生成参考结果，但已经填写的计划、记录和进度不会丢失。",
      action: "为 DeepSeek 账户充值后，再点击原来的 AI 按钮即可恢复。",
      retryable: false,
    };
  }
  if (status === 429) {
    return {
      code: "rate_limited",
      title: "DeepSeek 请求过于频繁",
      message: "当前请求达到了接口速率上限，这通常不是余额用完。",
      action: "稍等一会儿再试，不需要重复快速点击。",
      retryable: true,
    };
  }
  if (status === 401) {
    return {
      code: "invalid_key",
      title: "DeepSeek API Key 无效",
      message: "当前密钥没有通过 DeepSeek 的身份验证，AI 功能暂时不可用。",
      action: "检查本机 .env.local 中的 DeepSeek API Key。",
      retryable: false,
    };
  }
  if (status === 400 || status === 422) {
    return {
      code: "request_failed",
      title: "DeepSeek 请求格式异常",
      message: "接口没有接受这次请求，已有内容不会受到影响。",
      action: "可以稍后重试；如果持续出现，需要检查模型或请求参数。",
      retryable: true,
    };
  }
  return {
    code: "provider_unavailable",
    title: "DeepSeek 服务暂时不可用",
    message: "接口当前繁忙或出现服务异常，已有内容不会受到影响。",
    action: "请稍后再试。",
    retryable: true,
  };
}

export const AI_NOT_CONFIGURED: AiServiceIssue = {
  code: "not_configured",
  title: "AI 功能未启用",
  message: "AI 默认关闭，计划、记录与复盘可照常使用。",
  action: "按 README 配置本机 AI 选项并重新启动后即可使用。",
  retryable: false,
};

export const AI_INVALID_RESPONSE: AiServiceIssue = {
  code: "invalid_response",
  title: "DeepSeek 返回内容不完整",
  message: "接口已经响应，但这次结果无法安全地用于计算或生成计划。",
  action: "请再试一次；如果持续出现，可以简化输入内容。",
  retryable: true,
};

export const AI_NETWORK_UNAVAILABLE: AiServiceIssue = {
  code: "provider_unavailable",
  title: "暂时无法连接 DeepSeek",
  message: "网站目前没有成功连接到 DeepSeek，已有内容不会受到影响。",
  action: "请稍后再试。",
  retryable: true,
};

export function aiIssueResponse(
  issue: AiServiceIssue,
  status = issue.code === "rate_limited" ? 429 : 503,
) {
  return Response.json(
    { error: `${issue.title}。${issue.action}`, issue },
    { status },
  );
}
