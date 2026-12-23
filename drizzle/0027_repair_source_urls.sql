-- Issue #13: repair source URLs that can never succeed as stored. Checked 2026-12-23.
-- The www hosts of these institutes serve invalid certificates (HTTP 526 at the edge); the bare hosts are valid.
UPDATE sources SET url='https://psych.cas.cn/team/rczp/index.html' WHERE id='cas-psych-recruit';
--> statement-breakpoint
UPDATE sources SET url='https://psych.cas.cn/edu/zsxx/bszs/' WHERE id='cas-psych-admissions';
--> statement-breakpoint
UPDATE sources SET url='https://ia.cas.cn/qtgn/tzgg/' WHERE id='casia-opportunities';
--> statement-breakpoint
UPDATE sources SET url='https://ia.cas.cn/yjsjy/zs/bszs/' WHERE id='casia-admissions';
--> statement-breakpoint
UPDATE sources SET url='https://psy.pku.edu.cn/szdw/qzjy/jsyjy/lh/index.htm' WHERE id='mentor-huan-luo';
--> statement-breakpoint
-- Pages that moved.
UPDATE sources SET url='https://ibp.cas.cn/2020jyc/' WHERE id='cas-ibp-admissions';
--> statement-breakpoint
UPDATE sources SET url='https://www.ccmu.edu.cn/zp/index.htm' WHERE id='ccmu-recruit';
--> statement-breakpoint
UPDATE sources SET url='https://mistral.ai/careers/' WHERE id='mistral-careers';
--> statement-breakpoint
UPDATE sources SET url='https://jobs.hku.hk/jobs/search' WHERE id='hku-career-opportunities';
--> statement-breakpoint
UPDATE sources SET url='https://jobs.hku.hk/jobs/search?query=research+assistant' WHERE id='hku-research-staff-jobs';
--> statement-breakpoint
-- A new URL starts from a fresh baseline, so the first fetch is not reported as a content change.
UPDATE sources SET etag=NULL,last_modified=NULL,content_hash=NULL,final_url=NULL,last_status_code=NULL,
  consecutive_failures=0,last_checked_at=NULL,updated_at=CURRENT_TIMESTAMP
WHERE id IN ('cas-psych-recruit','cas-psych-admissions','casia-opportunities','casia-admissions','mentor-huan-luo',
  'cas-ibp-admissions','ccmu-recruit','mistral-careers','hku-career-opportunities','hku-research-staff-jobs');
--> statement-breakpoint
-- Public opportunity links that pointed at the same broken pages.
UPDATE opportunities SET url=(SELECT s.url FROM sources s WHERE s.id=opportunities.source_id),updated_at=CURRENT_TIMESTAMP
WHERE id IN ('cas-psych-2027-phd-watch','casia-2027-brain-ai-phd-watch','cas-ibp-2027-phd-watch','ccmu-brain-ra-watch','hku-early-career-focus');
--> statement-breakpoint
UPDATE opportunities SET url='https://psych.cas.cn/team/rczp/202601/t20260105_8095749.html',updated_at=CURRENT_TIMESTAMP WHERE id='cas-psych-jiang-ra-2026';
--> statement-breakpoint
-- Sites that refuse automated access: keep them listed for manual checking, as with earlier restricted sources.
UPDATE sources SET enabled=0,consecutive_failures=0,description=description||'官网拒绝自动访问，保留为人工核对来源。',updated_at=CURRENT_TIMESTAMP
WHERE id IN ('mentor-matthew-rushworth','mentor-tim-behrens','mentor-konrad-kording','alan-turing-opportunities','ucl-uela-2027');
--> statement-breakpoint
-- Job postings that closed in August 2026 and were removed by HKU.
UPDATE sources SET enabled=0,consecutive_failures=0,description=description||'该职位页面已由官网下线，停止自动采集。',updated_at=CURRENT_TIMESTAMP
WHERE id IN ('hku-psych-ra-536755','hku-psycho-oncology-ra-536719');
