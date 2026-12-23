-- 按排期领取任务时避免对所有同一时间入队的格子排序与重复扫表。
CREATE INDEX jobs_schedule ON jobs(status,due,created);
CREATE INDEX jobs_recent_calls ON jobs(pid,started) WHERE kind<>'local';
CREATE INDEX jobs_by_tenant ON jobs(pid,created);

