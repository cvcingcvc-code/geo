// 截止时间为开区间。首次通过时间保留作流程记录，报告采用截止前最近一次核验。
// 先限制项目，再对每条发布按时间和写入顺序排序，兼容 SQLite 和 SQL.js。
export function releasesBefore(pid: string, until: number) {
  return {
    sql: `SELECT l.id,l.pid,l.versionId,l.url,l.channel,l.published,c.result,c.created AS checked
      FROM releases l LEFT JOIN (
        SELECT rc.pid,rc.release,rc.result,rc.created,
          row_number() OVER (PARTITION BY rc.release ORDER BY rc.created DESC,rc.rowid DESC) AS seq
        FROM release_checks rc WHERE rc.pid=? AND rc.created<?
      ) c ON c.pid=l.pid AND c.release=l.id AND c.seq=1
      WHERE l.pid=? AND l.created<? AND l.published<?`,
    params: [pid, until, pid, until, until] as const,
  }
}
