export const PRESET_MODELS = [
  {
    label: 'DeepSeek 官方',
    model: 'deepseek-chat',
    url: 'https://api.deepseek.com/v1',
    hint: '需填 DeepSeek 官方控制台申请的 sk- 密钥'
  },
  {
    label: '硅基流动 (SiliconFlow)',
    model: 'deepseek-ai/DeepSeek-V3',
    url: 'https://api.siliconflow.cn/v1',
    hint: '国内赠送额度的主流平台，支持 DeepSeek-V3'
  },
  {
    label: '通义千问 (Qwen)',
    model: 'qwen-plus',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    hint: '阿里云百炼 DashScope 兼容接口'
  },
  {
    label: '智谱 GLM-4',
    model: 'glm-4-flash',
    url: 'https://open.bigmodel.cn/api/paas/v4',
    hint: '智谱开放平台，密钥格式形如 id.secret'
  },
  {
    label: '月之暗面 (Kimi)',
    model: 'moonshot-v1-8k',
    url: 'https://api.moonshot.cn/v1',
    hint: 'Moonshot 开放平台兼容接口'
  },
  {
    label: 'OpenAI (GPT-4o)',
    model: 'gpt-4o-mini',
    url: 'https://api.openai.com/v1',
    hint: 'OpenAI 官方接口（需海外网络或代理）'
  },
  {
    label: 'Ollama 本地模型',
    model: 'qwen2.5:7b',
    url: 'http://127.0.0.1:11434/v1',
    hint: '本地部署免 API Key 直接可用'
  }
] as const

export const VISION_PRESET_MODELS = [
  {
    label: '硅基流动 Qwen2.5-VL-72B',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
    url: 'https://api.siliconflow.cn/v1',
    hint: '支持高精度英文手写识图（硅基流动免费/低价）'
  },
  {
    label: '智谱 GLM-4V-Flash (免费)',
    model: 'glm-4v-flash',
    url: 'https://open.bigmodel.cn/api/paas/v4',
    hint: '智谱开放平台免费多模态视觉模型'
  },
  {
    label: '通义 Qwen-VL-Plus',
    model: 'qwen-vl-plus',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    hint: '阿里云百炼视觉模型'
  },
  {
    label: 'OpenAI GPT-4o-mini',
    model: 'gpt-4o-mini',
    url: 'https://api.openai.com/v1',
    hint: '原生支持文本与图像输入'
  }
] as const
