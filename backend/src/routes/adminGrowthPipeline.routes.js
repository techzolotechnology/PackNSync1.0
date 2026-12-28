import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { EMPTY_WORKSPACE, applyGrowthChange, summarizeGrowth, summarizeCampaignActions } from '../utils/growthPipeline.js';
import { readCampaignActions } from '../utils/websiteGrowthStore.js';

// Mount only below the existing admin authentication, role and completed MFA gate.
export const adminGrowthPipelineRouter = Router();
const KEY='pickandsync-growth';
const deny=(message,code=400)=>{ throw new AppError(message,code); };
adminGrowthPipelineRouter.use((req,res,next)=>{res.set('Cache-Control','no-store'); next();});
adminGrowthPipelineRouter.use(rateLimit({windowMs:60_000,limit:60,standardHeaders:true,legacyHeaders:false}));
async function readActivation() {
    const end=new Date(), start=new Date(end.getTime()-30*86400000);
    // Use canonical records, not client telemetry. Counts reflect current statuses,
    // and joinedAt is membership creation time, not necessarily approval time.
    const rows=await prisma.$queryRaw`
        WITH creators AS (
            SELECT DISTINCT "organizerId" AS uid FROM "trips"
            WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND status NOT IN ('DRAFT','CANCELLED')
        ), members AS (
            SELECT DISTINCT tm."userId" AS uid FROM "trip_members" tm
            JOIN "trips" t ON t.id=tm."tripId"
            WHERE tm."joinedAt" >= ${start} AND tm."joinedAt" < ${end}
              AND tm.status='APPROVED' AND t.status NOT IN ('DRAFT','CANCELLED')
              AND tm."userId"<>t."organizerId"
        ), activated AS (SELECT uid FROM creators UNION SELECT uid FROM members)
        SELECT (SELECT COUNT(*)::int FROM creators) AS creators,
               (SELECT COUNT(*)::int FROM members) AS members,
               (SELECT COUNT(*)::int FROM activated) AS distinct
    `;
    return {...rows[0],start:start.toISOString(),end:end.toISOString(),target:100,definition:'Distinct organisers of non-draft, non-cancelled trips or currently approved non-organiser memberships created in the last 30 days. Membership creation can predate approval; not completed trips.'};
}
adminGrowthPipelineRouter.get('/',async(req,res)=>{
    const [row,activation,actions]=await Promise.all([prisma.growthWorkspace.findUnique({where:{id:KEY}}),readActivation(),readCampaignActions(prisma)]);
    res.json({success:true,data:{version:row?.version??0,...summarizeGrowth(row?.state??EMPTY_WORKSPACE()),activation,
        campaignActionsAvailable:actions.available,campaignActions:summarizeCampaignActions(actions.rows)}});
});
adminGrowthPipelineRouter.post('/change',async(req,res)=>{
    // Existing bearer authentication + MFA is mandatory. Require JSON/non-simple request.
    if(!req.is('application/json') || !req.get('authorization')?.startsWith('Bearer ')) deny('Authenticated JSON request required.',415);
    const {version,...change}=req.body||{};
    if(!Number.isSafeInteger(version)||version<0) deny('A workspace version is required.');
    const result=await prisma.$transaction(async(tx)=>{
        const row=await tx.growthWorkspace.findUnique({where:{id:KEY}});
        if((row?.version??0)!==version) deny('Workspace changed. Refresh before trying again.',409);
        const next=applyGrowthChange(row?.state??EMPTY_WORKSPACE(),change);
        if(row){
            const updated=await tx.growthWorkspace.updateMany({where:{id:KEY,version},data:{state:next,version:{increment:1}}});
            if(updated.count!==1) deny('Workspace changed. Refresh before trying again.',409);
        }else{
            try{await tx.growthWorkspace.create({data:{id:KEY,version:1,state:next}});}
            catch(err){if(err.code==='P2002') deny('Workspace changed. Refresh before trying again.',409);throw err;}
        }
        await tx.adminAuditLog.create({data:{adminId:req.user.id,action:'GROWTH_WORKSPACE_CHANGE',targetType:'GROWTH',targetId:KEY,summary:'Growth workspace: '+change.action,metadata:{version:version+1,action:change.action}}});
        return {version:version+1,...summarizeGrowth(next)};
    });
    res.json({success:true,data:result});
});
