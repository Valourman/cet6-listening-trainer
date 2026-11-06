import type { Config } from 'drizzle-kit'

/**
 * drizzle-kit 只负责「生成 SQL 迁移文件」，
 * 运行时迁移由 src/main/db/migrator.ts 在主进程启动时执行。
 */
export default {
  dialect: 'sqlite',
  schema: './src/main/db/schema.ts',
  out: './src/main/db/migrations',
  verbose: true,
  strict: true
} satisfies Config
