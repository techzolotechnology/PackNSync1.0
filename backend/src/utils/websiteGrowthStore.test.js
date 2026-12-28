import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordWebsiteGrowth, readCampaignActions } from './websiteGrowthStore.js';

const event={event:'trip_created',source:'SEO',landing:'Trip planner',campaign:'qa-plan',market:'',vehicle:''};
afterEach(()=>vi.unstubAllEnvs());

describe('campaign reporting safe rollout and rollback',()=>{
    it('explicit emergency switch retains legacy counts and reports unavailable',async()=>{
        vi.stubEnv('WEBSITE_CAMPAIGN_REPORTING_ENABLED','false');
        const db={$executeRaw:vi.fn(),$queryRaw:vi.fn()};
        await recordWebsiteGrowth(db,event);
        expect(db.$executeRaw).toHaveBeenCalledOnce();
        expect(db.$executeRaw.mock.calls[0][0].join('')).not.toContain('WebsiteCampaignDaily');
        expect(await readCampaignActions(db)).toEqual({available:false,rows:[]});
        expect(db.$queryRaw).not.toHaveBeenCalled();
    });
    it('does not swallow unrelated database errors or double count',async()=>{
        const failure={code:'P2010',meta:{code:'23505'}};
        const db={$executeRaw:vi.fn().mockRejectedValue(failure),$queryRaw:vi.fn().mockRejectedValue(failure)};
        await expect(recordWebsiteGrowth(db,event)).rejects.toBe(failure);
        expect(db.$executeRaw).toHaveBeenCalledOnce();
        await expect(readCampaignActions(db)).rejects.toBe(failure);
    });
});
