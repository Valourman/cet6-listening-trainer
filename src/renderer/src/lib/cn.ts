/** 拼接 className，过滤掉假值。项目里不引 clsx，一个函数够用。 */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}
