import type { StatsOverview, StatsRange } from '../../../shared/types/domain'

/** 统计仓储。M4 实现。全部为派生查询，不落冗余表。 */
export interface StatsRepository {
  overview(range: StatsRange): StatsOverview
}

export const statsRepo: StatsRepository = {
  overview(_range: StatsRange): StatsOverview {
    throw new Error('M4 实现')
  }
}
