import express from 'express';
import publicRouter from './public.js';
import agentRouter from './agent.js';
import githubRouter from './github.js';
import webhooksRouter from './webhooks.js';
import serversRouter from './servers.js';
import appsRouter from './apps.js';
import deploymentsRouter from './deployments.js';
import domainsRouter from './domains.js';
import jobsRouter from './jobs.js';
import storeRouter from './store.js';
import billingRouter from './billing.js';
import firewallsRouter from './firewalls.js';
import metricsRouter from './metrics.js';
import cronsRouter from './crons.js';
import volumesRouter from './volumes.js';
import backupsRouter from './backups.js';

const router = express.Router();

router.use('/', publicRouter);
router.use('/', agentRouter);
router.use('/', webhooksRouter);
router.use('/', githubRouter);
router.use('/', billingRouter);
router.use('/', serversRouter);
router.use('/', appsRouter);
router.use('/', deploymentsRouter);
router.use('/', domainsRouter);
router.use('/', jobsRouter);
router.use('/', storeRouter);
router.use('/', firewallsRouter);
router.use('/', metricsRouter);
router.use('/', cronsRouter);
router.use('/', volumesRouter);
router.use('/', backupsRouter);

export default router;
