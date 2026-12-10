import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import cron from 'node-cron';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { User, PendingSignup, Project, Submission, WalletTransaction, Payout, ProjectMessage } from './models.js';
import { sendEmail, sendWhatsApp, mailTransport } from './notifications.js';

const app = express();
for (const method of ['get', 'post', 'patch', 'delete']) {
    const orig = app[method].bind(app);
    app[method] = (routePath, ...handlers) => orig(routePath, ...handlers.map((fn) =>
        typeof fn === 'function' && fn.length < 4
            ? (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
            : fn
    ));
}
const isVercel = Boolean(process.env.VERCEL);

const generateOtp = () => String(crypto.randomInt(100000, 1000000));
const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');
const isValidSubmissionLink = (raw) => {
    try {
        const url = new URL((raw || '').trim());
        if (!['http:', 'https:'].includes(url.protocol)) return false;
        const host = url.hostname.toLowerCase();
        const pathName = url.pathname || '';
        const hasPathOrQuery = (pathName && pathName !== '/') || url.search.length > 1;
        if (host === 'drive.google.com' || host === 'docs.google.com') {
            return /^\/(file\/d\/|drive\/(u\/\d+\/)?folders\/|open)/i.test(pathName + url.search) || hasPathOrQuery;
        }
        if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
            return (pathName === '/watch' && url.searchParams.has('v')) || /^\/(shorts|embed|live)\/[^/]+/i.test(pathName);
        }
        if (host === 'youtu.be') {
            return pathName.length > 1;
        }
        return false;
    } catch {
        return false;
    }
};

const allowedOrigins = [
    process.env.CLIENT_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null,
    'http://localhost:5173'
].filter(Boolean);
app.use(cors({ origin: allowedOrigins }));
app.use(express.json());
const uploadDir = isVercel ? '/tmp/uploads' : path.resolve(process.env.UPLOAD_DIR || 'uploads');
if (!isVercel) {
    fs.mkdirSync(uploadDir, { recursive: true });
    app.use('/uploads', express.static(uploadDir));
}
const storage = isVercel
    ? multer.memoryStorage()
    : multer.diskStorage({ destination: uploadDir, filename: (_, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/[^a-z0-9_.-]/gi, '_')}`) });
const upload = multer({ storage, limits: { fileSize: (isVercel ? 4 : 8) * 1024 * 1024 } });
app.use(async (req, res, next) => {
    try {
        await ensureReady();
        next();
    } catch (error) {
        next(error);
    }
});

const auth = (roles) => (req, res, next) => {
    try {
        const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ message: 'Authentication required' });
        req.user = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret');
        if (roles && !roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied' });
        next();
    } catch { res.status(401).json({ message: 'Invalid or expired token' }); }
};

app.post('/api/auth/login', async (req, res, next) => {
    try {
        const { email, role } = req.body;
        const normalizedEmail = email?.toLowerCase().trim();
        if (!normalizedEmail) return res.status(400).json({ message: 'Email address is required' });
        const user = await User.findOne({ email: normalizedEmail, active: true });
        if (!user) return res.status(404).json({ message: 'No active account found for this email' });
        if (role && ['admin', 'editor'].includes(role) && user.role !== role) return res.status(403).json({ message: `This account is not an ${role}` });
        if (user.role === 'editor' && user.emailVerified === false) return res.status(403).json({ message: 'Please verify your email first' });
        if (!mailTransport()) return res.status(503).json({ message: 'Email OTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS.' });

        const otp = generateOtp();
        user.otpHash = hashOtp(otp);
        user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
        user.otpPurpose = 'login';
        await user.save();

        try {
            await sendEmail(user.email, 'Your FrameFlow login OTP', `Your FrameFlow login verification code is ${otp}. It expires in 10 minutes.`);
        } catch (mailError) {
            user.otpHash = undefined;
            user.otpExpires = undefined;
            user.otpPurpose = undefined;
            await user.save();
            throw mailError;
        }
        res.json({ otpRequired: true, email: user.email, role: user.role, message: 'A 6-digit login OTP was sent to your email.' });
    } catch (error) { next(error); }
});

app.post('/api/auth/login/otp/resend', async (req, res, next) => {
    try {
        if (!mailTransport()) return res.status(503).json({ message: 'Email OTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS.' });
        const normalizedEmail = req.body.email?.toLowerCase().trim();
        const role = req.body.role;
        const user = await User.findOne({ email: normalizedEmail, active: true });
        if (!user) return res.status(404).json({ message: 'No active account found for this email' });
        if (role && ['admin', 'editor'].includes(role) && user.role !== role) return res.status(403).json({ message: `This account is not an ${role}` });

        const otp = generateOtp();
        user.otpHash = hashOtp(otp);
        user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
        user.otpPurpose = 'login';
        await user.save();

        await sendEmail(user.email, 'Your FrameFlow login OTP', `Your FrameFlow login verification code is ${otp}. It expires in 10 minutes.`);
        res.json({ message: 'A new 6-digit login OTP was sent to your email.' });
    } catch (error) { next(error); }
});

app.post('/api/auth/login/otp/verify', async (req, res, next) => {
    try {
        const normalizedEmail = req.body.email?.toLowerCase().trim();
        const { otp, role } = req.body;
        const cleanOtp = String(otp || '').trim();
        const user = await User.findOne({ email: normalizedEmail, active: true });
        if (!user || !user.otpHash || !user.otpExpires) return res.status(400).json({ message: 'Request a new login OTP first' });
        if (role && ['admin', 'editor'].includes(role) && user.role !== role) return res.status(403).json({ message: `This account is not an ${role}` });
        if (user.otpPurpose !== 'login') return res.status(400).json({ message: 'Invalid OTP purpose' });
        if (user.otpExpires < new Date()) return res.status(400).json({ message: 'OTP has expired. Request a new one.' });
        if (hashOtp(cleanOtp) !== user.otpHash) return res.status(400).json({ message: 'Invalid OTP' });

        user.otpHash = undefined;
        user.otpExpires = undefined;
        user.otpPurpose = undefined;
        await user.save();

        const token = jwt.sign({ id: user._id, role: user.role, name: user.name }, process.env.JWT_SECRET || 'dev-secret', { expiresIn: '7d' });
        res.json({ token, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
    } catch (error) { next(error); }
});

app.post('/api/auth/password/forgot', async (req, res, next) => {
    try {
        const normalizedEmail = req.body.email?.toLowerCase().trim();
        const role = req.body.role;
        if (!normalizedEmail) return res.status(400).json({ message: 'Email address is required' });
        if (!mailTransport()) return res.status(503).json({ message: 'Email OTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS.' });

        const user = await User.findOne({ email: normalizedEmail, active: true });
        if (!user) return res.status(404).json({ message: 'No active account found for this email' });
        if (role && ['admin', 'editor'].includes(role) && user.role !== role) {
            return res.status(403).json({ message: `This account is not an ${role}` });
        }

        const otp = generateOtp();
        user.otpHash = hashOtp(otp);
        user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
        user.otpPurpose = 'reset';
        await user.save();

        try {
            await sendEmail(normalizedEmail, 'Reset your FrameFlow password', `Your FrameFlow password reset code is ${otp}. It expires in 10 minutes.`);
        } catch (mailError) {
            user.otpHash = undefined;
            user.otpExpires = undefined;
            user.otpPurpose = undefined;
            await user.save();
            throw mailError;
        }
        res.json({ message: 'A 6-digit password reset OTP was sent to your email.' });
    } catch (error) { next(error); }
});

app.post('/api/auth/password/reset', async (req, res, next) => {
    try {
        const normalizedEmail = req.body.email?.toLowerCase().trim();
        const cleanOtp = String(req.body.otp || '').trim();
        const newPassword = req.body.newPassword || '';
        if (!normalizedEmail || !cleanOtp || newPassword.length < 8) {
            return res.status(400).json({ message: 'Email, 6-digit OTP and an 8-character password are required' });
        }

        const user = await User.findOne({ email: normalizedEmail, active: true });
        if (!user || !user.otpHash || !user.otpExpires) return res.status(400).json({ message: 'Request a password reset OTP first' });
        if (user.otpExpires < new Date()) return res.status(400).json({ message: 'OTP has expired. Request a new one.' });
        if (user.otpPurpose !== 'reset') return res.status(400).json({ message: 'Invalid OTP purpose' });
        if (hashOtp(cleanOtp) !== user.otpHash) return res.status(400).json({ message: 'Invalid OTP' });

        user.password = await bcrypt.hash(newPassword, 10);
        user.otpHash = undefined;
        user.otpExpires = undefined;
        user.otpPurpose = undefined;
        if (user.role === 'editor') user.emailVerified = true;
        await user.save();

        res.json({ message: 'Password updated. You can now sign in with your new password.', role: user.role });
    } catch (error) { next(error); }
});

app.post('/api/auth/admin/signup', async (req, res, next) => {
    try {
        const { name, email, password, phone, signupCode } = req.body;
        const normalizedEmail = email?.toLowerCase().trim();
        if (!process.env.ADMIN_SIGNUP_CODE || signupCode !== process.env.ADMIN_SIGNUP_CODE) {
            return res.status(403).json({ message: 'A valid admin signup code is required' });
        }
        if (!name?.trim() || !normalizedEmail || !password || password.length < 8) {
            return res.status(400).json({ message: 'Name, email and an 8-character password are required' });
        }
        if (await User.findOne({ email: normalizedEmail })) {
            return res.status(409).json({ message: 'An account with this email already exists' });
        }
        await User.create({
            name: name.trim(), email: normalizedEmail, password: await bcrypt.hash(password, 10),
            role: 'admin', phone: phone?.trim(), active: true, emailVerified: true
        });
        res.status(201).json({ message: 'Admin account created. You can now sign in.' });
    } catch (error) { next(error); }
});

app.get('/api/me', auth(), async (req, res) => {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(401).json({ message: 'Session expired. Please sign in again.' });
    res.json(user);
});

app.patch('/api/me', auth(['admin', 'client', 'editor']), async (req, res, next) => {
    try {
        const allowed = ['name', 'email', 'phone'];
        const updates = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
        if (updates.email) updates.email = updates.email.toLowerCase().trim();
        const existing = updates.email ? await User.findOne({ email: updates.email, _id: { $ne: req.user.id } }) : null;
        if (existing) return res.status(409).json({ message: 'This email is already in use' });
        const user = await User.findByIdAndUpdate(req.user.id, updates, { new: true, runValidators: true }).select('-password');
        if (!user) return res.status(404).json({ message: 'Account not found' });
        res.json(user);
    } catch (error) { next(error); }
});

app.post('/api/admin/notifications/test', auth(['admin']), async (req, res, next) => {
    try {
        const admin = await User.findById(req.user.id);
        if (!admin?.email) return res.status(400).json({ message: 'Admin email is not configured' });
        await sendEmail(admin.email, 'FrameFlow notification test', 'This is a test notification from your FrameFlow admin workspace.');
        await sendWhatsApp(admin.phone, 'FrameFlow test message: your WhatsApp notifications are configured.');
        res.json({ message: 'Test notification sent', email: admin.email, phone: admin.phone || null });
    } catch (error) { next(error); }
});

app.post('/api/admin/editors', auth(['admin']), async (req, res, next) => {
    try {
        const password = await bcrypt.hash(req.body.password || 'Password123!', 10);
        const user = await User.create({ ...req.body, role: 'editor', roleType: req.body.roleType || 'Editor', password, emailVerified: true });
        res.status(201).json(await User.findById(user._id).select('-password'));
    } catch (error) { next(error); }
});

app.get('/api/admin/editors', auth(['admin']), async (req, res) => {
    res.json(await User.find({ role: 'editor' }).select('-password').sort({ name: 1 }));
});

app.patch('/api/admin/editors/:id', auth(['admin']), async (req, res) => {
    const { active } = req.body;
    res.json(await User.findByIdAndUpdate(req.params.id, { active }, { new: true }).select('-password'));
});

app.get('/api/projects', auth(['admin', 'editor', 'client']), async (req, res) => {
    let query = {};
    if (req.user.role === 'editor') query = { $or: [{ status: 'Open' }, { assignedEditor: req.user.id }] };
    if (req.user.role === 'client') query = { createdBy: req.user.id };
    const projects = await Project.find(query).populate('assignedEditor', 'name email').sort({ createdAt: -1 });
    res.json(projects);
});

app.get('/api/projects/:id', auth(['admin', 'editor', 'client']), async (req, res) => {
    const project = await Project.findById(req.params.id).populate('assignedEditor', 'name email');
    if (!project) return res.status(404).json({ message: 'Project not found' });
    res.json(project);
});

app.post('/api/projects', auth(['admin', 'client']), async (req, res, next) => {
    try {
        const project = await Project.create({ ...req.body, createdBy: req.user.id, status: 'Open' });
        const editors = await User.find({ role: 'editor', active: true });
        await Promise.all(editors.flatMap((editor) => [
            sendEmail(editor.email, 'New editing project available', `${project.name} is open. Deadline: ${new Date(project.deadline).toLocaleDateString()}`),
            sendWhatsApp(editor.phone, `New project: ${project.name}. Quoted: ₹${project.amount}. Login to FrameFlow to claim it.`)
        ]));
        res.status(201).json(project);
    } catch (error) { next(error); }
});

app.patch('/api/projects/:id', auth(['admin', 'client']), async (req, res) => {
    const allowed = ['name', 'clientName', 'footageLink', 'referenceLink', 'amount', 'description', 'deadline'];
    const update = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
    const project = await Project.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!project) return res.status(404).json({ message: 'Project not found' });
    res.json(project);
});

app.post('/api/projects/:id/claim', auth(['editor']), async (req, res, next) => {
    try {
        const existing = await Project.findById(req.params.id);
        if (!existing) return res.status(404).json({ message: 'Project not found' });
        if (existing.deadline && new Date(existing.deadline) <= new Date()) {
            return res.status(400).json({ message: 'This project deadline has already passed' });
        }

        const project = await Project.findOneAndUpdate(
            { _id: req.params.id, status: 'Open', assignedEditor: null },
            { $set: { status: 'In Progress', assignedEditor: req.user.id, acceptedAt: new Date() } },
            { new: true }
        );
        if (!project) return res.status(409).json({ message: 'This project was just accepted by another editor' });

        const [editor, admins] = await Promise.all([
            User.findById(req.user.id).select('name email phone'),
            User.find({ role: 'admin', active: true }).select('name email phone')
        ]);

        const editorName = editor?.name || 'An editor';
        const deadline = new Date(project.deadline).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const emailText = `Project claimed\n\nProject: ${project.name}\nClient: ${project.clientName}\nAmount: ₹${project.amount}\nDeadline: ${deadline}\nEditor: ${editorName}\nEditor email: ${editor?.email || 'Not available'}\nEditor phone: ${editor?.phone || 'Not available'}\n\nPlease open FrameFlow to track the project.`;
        const whatsappText = `FrameFlow: “${project.name}” was claimed by ${editorName} (${editor?.phone || editor?.email || 'editor'}). Deadline: ${deadline}. Amount: ₹${project.amount}.`;

        await Promise.allSettled(admins.flatMap((admin) => [
            sendEmail(admin.email, `Project claimed: ${project.name}`, emailText),
            sendWhatsApp(admin.phone, whatsappText)
        ]));

        res.json(project);
    } catch (error) { next(error); }
});

app.post('/api/projects/:id/submissions', auth(['editor']), async (req, res, next) => {
    try {
        const project = await Project.findOne({ _id: req.params.id, assignedEditor: req.user.id });
        if (!project) return res.status(403).json({ message: 'You are not assigned to this project' });
        if (!['In Progress', 'Revision Requested'].includes(project.status)) {
            return res.status(409).json({ message: 'This project has already been submitted for review' });
        }
        if (project.deadline && new Date() > new Date(project.deadline)) {
            return res.status(400).json({ message: 'Submission time expired (00:00:00). Contact admin to extend the deadline.' });
        }
        const finalLink = (req.body.link || '').trim();
        if (!isValidSubmissionLink(finalLink)) {
            return res.status(400).json({ message: 'Only a valid Google Drive or YouTube video/folder link is allowed' });
        }
        const submission = await Submission.create({ project: project._id, editor: req.user.id, link: finalLink, status: 'Submitted' });
        project.status = 'Submitted';
        project.adminApproved = false;
        await project.save();

        const [editor, admins] = await Promise.all([
            User.findById(req.user.id).select('name email'),
            User.find({ role: 'admin', active: true }).select('email phone')
        ]);
        const adminEmails = [...new Set([process.env.ADMIN_EMAIL, ...admins.map((a) => a.email)].filter(Boolean))];
        const editorLabel = editor?.name || 'An editor';
        const mailText = `New video submitted for review\n\nProject: ${project.name}\nClient: ${project.clientName}\nEditor: ${editorLabel} (${editor?.email || ''})\nFinal video link: ${finalLink}\n\nOpen FrameFlow Review queue to approve or request revisions.`;
        await Promise.allSettled([
            ...adminEmails.map((email) => sendEmail(email, `Ready for review: ${project.name}`, mailText)),
            ...admins.map((admin) => sendWhatsApp(admin.phone, `FrameFlow: ${editorLabel} submitted "${project.name}" for review. Link: ${finalLink}`))
        ]);

        res.status(201).json(submission);
    } catch (error) { next(error); }
});

app.get('/api/submissions', auth(['admin', 'editor', 'client']), async (req, res) => {
    let query = {};
    if (req.user.role === 'editor') query.editor = req.user.id;
    if (req.user.role === 'client') {
        const projects = await Project.find({ createdBy: req.user.id }).select('_id');
        query.project = { $in: projects.map((item) => item._id) };
    }
    res.json(await Submission.find(query).populate('project').populate('editor', 'name email').sort({ createdAt: -1 }));
});

app.patch('/api/submissions/:id/review', auth(['admin']), upload.single('voiceNote'), async (req, res, next) => {
    try {
        const submission = await Submission.findById(req.params.id).populate('project').populate('editor');
        if (!submission) return res.status(404).json({ message: 'Submission not found' });
        const { action, comment, deadline } = req.body;
        if (action === 'revision') {
            const trimmedComment = (comment || '').trim();
            if (!trimmedComment && !req.file) {
                return res.status(400).json({ message: 'Record a voice message or enter rework notes' });
            }
            submission.status = 'Revision Requested';
            submission.comment = trimmedComment || 'Voice rework instructions attached';
            submission.voiceNoteUrl = req.file
                ? (isVercel ? `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}` : `/uploads/${req.file.filename}`)
                : null;
            submission.project.status = 'Revision Requested';
            submission.project.adminApproved = false;
            if (deadline) {
                const parsedDeadline = new Date(deadline);
                if (!Number.isNaN(parsedDeadline.getTime())) submission.project.deadline = parsedDeadline;
            }
            await Promise.all([submission.save(), submission.project.save()]);
            await Promise.allSettled([
                sendEmail(submission.editor?.email, `Rework requested: ${submission.project.name}`, `${submission.comment}\n\nOpen FrameFlow My projects to listen/view feedback and upload your updated edit.`),
                sendWhatsApp(submission.editor?.phone, `Rework requested for ${submission.project.name}: ${submission.comment}`)
            ]);
        } else if (action === 'approve') {
            submission.status = 'Approved'; submission.project.status = 'Admin Approved'; submission.project.adminApproved = true;
            await Promise.all([submission.save(), submission.project.save()]);
        } else return res.status(400).json({ message: 'Action must be revision or approve' });
        res.json(submission);
    } catch (error) { next(error); }
});

app.post('/api/projects/:id/client-approve', auth(['admin', 'client']), async (req, res, next) => {
    try {
        const project = await Project.findById(req.params.id);
        if (!project) return res.status(404).json({ message: 'Project not found' });
        if (!project.adminApproved) return res.status(400).json({ message: 'Admin approval is required first' });
        if (project.status === 'Completed') return res.status(409).json({ message: 'Project already completed' });
        project.clientApproved = true;
        project.status = 'Completed';
        await Promise.all([project.save(), WalletTransaction.create({ editor: project.assignedEditor, project: project._id, amount: project.amount, type: 'credit' })]);
        res.json(project);
    } catch (error) { next(error); }
});

app.get('/api/wallet', auth(['editor']), async (req, res) => {
    const transactions = await WalletTransaction.find({ editor: req.user.id }).populate('project', 'name').sort({ createdAt: -1 });
    const credits = transactions.filter((item) => item.type === 'credit').reduce((sum, item) => sum + item.amount, 0);
    const payouts = transactions.filter((item) => item.type === 'payout').reduce((sum, item) => sum + item.amount, 0);
    const payments = await Payout.find({ editor: req.user.id }).sort({ createdAt: -1 });
    res.json({ balance: credits - payouts, transactions, payments });
});

app.get('/api/admin/payments', auth(['admin']), async (req, res) => {
    const editors = await User.find({ role: 'editor' }).select('name email');
    const payments = await Promise.all(editors.map(async (editor) => {
        const transactions = await WalletTransaction.find({ editor: editor._id });
        const credit = transactions.filter((item) => item.type === 'credit').reduce((sum, item) => sum + item.amount, 0);
        const payout = transactions.filter((item) => item.type === 'payout').reduce((sum, item) => sum + item.amount, 0);
        const payouts = await Payout.find({ editor: editor._id }).sort({ createdAt: -1 });
        return { editor, balance: credit - payout, payouts };
    }));
    res.json(payments);
});

app.post('/api/admin/payouts', auth(['admin']), upload.single('screenshot'), async (req, res, next) => {
    const cleanupUploadedFile = async () => {
        if (!isVercel && req.file?.path) {
            await fs.promises.unlink(req.file.path).catch(() => undefined);
        }
    };
    try {
        const amount = Number(req.body.amount);
        const upiTransactionId = String(req.body.upiTransactionId || '').trim();
        if (!req.file || !req.body.editorId || amount <= 0) {
            await cleanupUploadedFile();
            return res.status(400).json({ message: 'Editor, amount and screenshot are required' });
        }
        if (!req.file.mimetype?.startsWith('image/')) {
            await cleanupUploadedFile();
            return res.status(400).json({ message: 'Invalid payment screenshot file type' });
        }
        if (!/^\d{12}$/.test(upiTransactionId)) {
            await cleanupUploadedFile();
            return res.status(400).json({ message: 'Invalid payment screenshot: a valid 12-digit UPI transaction ID is required' });
        }
        if (await Payout.findOne({ upiTransactionId })) {
            await cleanupUploadedFile();
            return res.status(409).json({ message: 'Invalid: this UPI transaction ID has already been used' });
        }
        const screenshotUrl = isVercel
            ? `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`
            : `/uploads/${req.file.filename}`;
        const payout = await Payout.create({ editor: req.body.editorId, amount, upiTransactionId, screenshotUrl });
        res.status(201).json(payout);
    } catch (error) {
        await cleanupUploadedFile();
        next(error);
    }
});

app.delete('/api/admin/payouts/:id/screenshot', auth(['admin']), async (req, res, next) => {
    try {
        const payout = await Payout.findById(req.params.id);
        if (!payout) return res.status(404).json({ message: 'Payout not found' });
        if (!payout.screenshotUrl) return res.status(404).json({ message: 'Payout screenshot not found' });
        if (payout.screenshotUrl.startsWith('data:')) {
            payout.screenshotUrl = null;
            await payout.save();
            return res.json(payout);
        }
        if (!payout.screenshotUrl.startsWith('/uploads/')) return res.status(400).json({ message: 'Invalid payout screenshot path' });

        const screenshotPath = path.resolve(uploadDir, path.basename(payout.screenshotUrl));
        if (path.dirname(screenshotPath) !== uploadDir) return res.status(400).json({ message: 'Invalid payout screenshot path' });
        try { await fs.promises.unlink(screenshotPath); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        payout.screenshotUrl = null;
        await payout.save();
        res.json(payout);
    } catch (error) { next(error); }
});

app.post('/api/payouts/:id/received', auth(['editor']), async (req, res) => {
    const payout = await Payout.findOne({ _id: req.params.id, editor: req.user.id, status: 'pending' });
    if (!payout) return res.status(404).json({ message: 'Payout not found' });
    payout.status = 'received'; payout.receivedAt = new Date();
    await Promise.all([payout.save(), WalletTransaction.create({ editor: req.user.id, amount: payout.amount, type: 'payout' })]);
    res.json(payout);
});

app.get('/api/admin/dashboard', auth(['admin']), async (req, res) => {
    const counts = await Promise.all(['Open', 'In Progress', 'Submitted', 'Revision Requested', 'Admin Approved', 'Completed'].map((status) => Project.countDocuments({ status })));
    const editors = await User.countDocuments({ role: 'editor' });
    res.json({ statuses: Object.fromEntries(['Open', 'In Progress', 'Submitted', 'Revision Requested', 'Admin Approved', 'Completed'].map((status, i) => [status, counts[i]])), editors });
});

if (!isVercel) {
    cron.schedule('0 9 1 * *', async () => {
        try {
            const editors = await User.find({ role: 'editor', active: true });
            for (const editor of editors) {
                const start = new Date(); start.setMonth(start.getMonth() - 1, 1); start.setHours(0, 0, 0, 0);
                const end = new Date(start); end.setMonth(end.getMonth() + 1);
                const projects = await Project.find({ assignedEditor: editor._id, status: 'Completed', updatedAt: { $gte: start, $lt: end } });
                const total = projects.reduce((sum, project) => sum + project.amount, 0);
                await sendEmail(editor.email, 'Your monthly pay slip', `Pay slip: ${projects.length} completed projects, total earned ₹${total}.`);
            }
        } catch (err) {
            console.error('Cron error:', err.message);
        }
    });
}

app.post('/api/auth/editor/signup', async (req, res, next) => {
    try {
        const { name, email, password, phone } = req.body;
        const normalizedEmail = email?.toLowerCase().trim();
        if (!name?.trim() || !normalizedEmail || !password || password.length < 8) {
            return res.status(400).json({ message: 'Name, email and an 8-character password are required' });
        }
        if (await User.findOne({ email: normalizedEmail })) {
            return res.status(409).json({ message: 'An account with this email already exists' });
        }
        if (!mailTransport()) {
            return res.status(503).json({ message: 'Email OTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS.' });
        }
        const otp = generateOtp();
        const pending = await PendingSignup.findOneAndUpdate(
            { email: normalizedEmail },
            {
                name: name.trim(),
                email: normalizedEmail,
                password: await bcrypt.hash(password, 10),
                phone: phone?.trim(),
                otpHash: hashOtp(otp),
                otpExpires: new Date(Date.now() + 10 * 60 * 1000)
            },
            { upsert: true, new: true }
        );
        try {
            await sendEmail(normalizedEmail, 'Verify your FrameFlow editor account', `Your FrameFlow verification code is ${otp}. It expires in 10 minutes.`);
        } catch (mailError) {
            await PendingSignup.deleteOne({ _id: pending._id });
            throw mailError;
        }
        res.status(200).json({ message: 'Verification OTP sent to your email. Enter the code to create your account.' });
    } catch (error) { next(error); }
});

app.post('/api/auth/editor/otp/request', async (req, res, next) => {
    try {
        if (!mailTransport()) return res.status(503).json({ message: 'Email OTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS.' });
        const normalizedEmail = req.body.email?.toLowerCase().trim();
        const purpose = req.body.purpose === 'signup' ? 'signup' : 'login';
        const otp = generateOtp();

        if (purpose === 'signup') {
            if (await User.findOne({ email: normalizedEmail })) return res.status(409).json({ message: 'This email is already registered' });
            const pending = await PendingSignup.findOne({ email: normalizedEmail });
            if (!pending) return res.status(404).json({ message: 'No pending signup found. Please submit the signup form first.' });
            pending.otpHash = hashOtp(otp);
            pending.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
            await pending.save();
            await sendEmail(normalizedEmail, 'Verify your FrameFlow editor account', `Your FrameFlow verification code is ${otp}. It expires in 10 minutes.`);
            return res.json({ message: 'A new 6-digit verification code was sent to your email.' });
        }

        const user = await User.findOne({ email: normalizedEmail, role: 'editor', active: true });
        if (!user) return res.status(404).json({ message: 'No active editor account found for this email' });
        if (!user.emailVerified) return res.status(403).json({ message: 'Verify your email first' });
        user.otpHash = hashOtp(otp);
        user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
        user.otpPurpose = 'login';
        await user.save();
        await sendEmail(normalizedEmail, 'Your FrameFlow login code', `Your login code is ${otp}. It expires in 10 minutes.`);
        res.json({ message: 'A 6-digit login code was sent to your email.' });
    } catch (error) { next(error); }
});

app.post('/api/auth/editor/otp/verify', async (req, res, next) => {
    try {
        const normalizedEmail = req.body.email?.toLowerCase().trim();
        const { otp, purpose = 'login' } = req.body;
        const cleanOtp = String(otp || '').trim();

        if (purpose === 'signup') {
            const pending = await PendingSignup.findOne({ email: normalizedEmail });
            if (!pending) return res.status(400).json({ message: 'No pending signup found. Please sign up again.' });
            if (pending.otpExpires < new Date()) return res.status(400).json({ message: 'OTP has expired. Request a new one.' });
            if (hashOtp(cleanOtp) !== pending.otpHash) return res.status(400).json({ message: 'Invalid OTP' });
            if (await User.findOne({ email: normalizedEmail })) {
                await PendingSignup.deleteOne({ _id: pending._id });
                return res.status(409).json({ message: 'An account with this email already exists' });
            }

            const user = await User.create({
                name: pending.name,
                email: pending.email,
                password: pending.password,
                role: 'editor',
                phone: pending.phone,
                active: true,
                emailVerified: true
            });
            await PendingSignup.deleteOne({ _id: pending._id });

            const token = jwt.sign({ id: user._id, role: user.role, name: user.name }, process.env.JWT_SECRET || 'dev-secret', { expiresIn: '7d' });
            return res.status(201).json({ token, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
        }

        const user = await User.findOne({ email: normalizedEmail, role: 'editor', active: true });
        if (!user || !user.otpHash || !user.otpExpires) return res.status(400).json({ message: 'Request a new OTP first' });
        if (user.otpExpires < new Date()) return res.status(400).json({ message: 'OTP has expired. Request a new one.' });
        if (user.otpPurpose !== purpose) return res.status(400).json({ message: 'Invalid OTP purpose' });
        if (hashOtp(cleanOtp) !== user.otpHash) return res.status(400).json({ message: 'Invalid OTP' });

        user.otpHash = undefined;
        user.otpExpires = undefined;
        user.otpPurpose = undefined;
        await user.save();

        const token = jwt.sign({ id: user._id, role: user.role, name: user.name }, process.env.JWT_SECRET || 'dev-secret', { expiresIn: '7d' });
        res.json({ token, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
    } catch (error) { next(error); }
});

app.get('/api/projects/:id/messages', auth(['admin', 'editor']), async (req, res) => {
    const project = await Project.findById(req.params.id).select('assignedEditor');
    if (!project) return res.status(404).json({ message: 'Project not found' });
    if (req.user.role === 'editor' && String(project.assignedEditor) !== String(req.user.id)) {
        return res.status(403).json({ message: 'Access denied' });
    }
    const messages = await ProjectMessage.find({ project: project._id }).populate('sender', 'name role').sort({ createdAt: 1 });
    res.json(messages);
});

app.post('/api/projects/:id/messages', auth(['admin', 'editor']), upload.single('voiceNote'), async (req, res) => {
    const project = await Project.findById(req.params.id).select('assignedEditor name');
    if (!project) return res.status(404).json({ message: 'Project not found' });
    if (!project.assignedEditor) return res.status(400).json({ message: 'An editor must accept this project before private chat starts' });
    if (req.user.role === 'editor' && String(project.assignedEditor) !== String(req.user.id)) {
        return res.status(403).json({ message: 'Access denied' });
    }
    const text = String(req.body.text || '').trim();
    if (!text && !req.file) {
        return res.status(400).json({ message: 'Type a message or record a voice note' });
    }
    const voiceNoteUrl = req.file
        ? (isVercel ? `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}` : `/uploads/${req.file.filename}`)
        : null;
    const message = await ProjectMessage.create({
        project: project._id,
        sender: req.user.id,
        senderRole: req.user.role,
        text,
        voiceNoteUrl
    });
    res.status(201).json(await ProjectMessage.findById(message._id).populate('sender', 'name role'));
});

app.delete('/api/projects/:id', auth(['admin']), async (req, res) => {
    const project = await Project.findByIdAndDelete(req.params.id);
    if (!project) return res.status(404).json({ message: 'Project not found' });
    await Promise.all([
        Submission.deleteMany({ project: req.params.id }),
        ProjectMessage.deleteMany({ project: req.params.id })
    ]);
    res.json({ message: 'Project deleted' });
});

app.use((error, req, res, next) => {
    console.error(error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
});

const port = process.env.PORT || 5000;
let mongoServer = null;
let readyPromise = null;
let listenersRegistered = false;

if (!listenersRegistered) {
    listenersRegistered = true;
    mongoose.connection.on('error', (err) => {
        console.error('MongoDB connection error:', err?.message || err);
        readyPromise = null;
    });
    mongoose.connection.on('disconnected', () => {
        readyPromise = null;
    });
}

async function initializeServer() {
    if (mongoose.connection.readyState !== 1) {
        try {
            await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/frameflow', { serverSelectionTimeoutMS: 10000, family: 4 });
            console.log('Connected to MongoDB');
        } catch (error) {
            if (isVercel) throw error;
            const memoryPkg = 'mongodb-memory-server';
            const { MongoMemoryServer } = await import(memoryPkg);
            mongoServer = await MongoMemoryServer.create();
            await mongoose.connect(mongoServer.getUri('frameflow'), { serverSelectionTimeoutMS: 5000 });
            console.log('Connected to embedded MongoDB (temporary local database)');
        }
    }

    const adminEmail = 'aswineswaran35@gmail.com';
    let admin = await User.findOne({ email: adminEmail });
    if (admin && admin.name !== 'Aswin') {
        admin.name = 'Aswin';
        await admin.save();
    }
    if (!admin) {
        await User.create({
            name: 'Aswin',
            email: adminEmail,
            password: await bcrypt.hash('Aswin@2005', 10),
            role: 'admin',
            phone: '919000000001'
        });
    }
}

function ensureReady() {
    if (mongoose.connection.readyState === 1) return Promise.resolve();
    if (!readyPromise) {
        readyPromise = initializeServer().catch((error) => {
            readyPromise = null;
            throw error;
        });
    }
    return readyPromise;
}

if (!isVercel) {
    process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));
    try {
        await ensureReady();
    } catch (error) {
        console.error('Startup DB init warning:', error.message);
    }
    app.listen(port, () => console.log(`FrameFlow API listening on port ${port}`));

    process.on('SIGINT', async () => {
        await mongoose.disconnect();
        if (mongoServer) await mongoServer.stop();
        process.exit(0);
    });
}

export default app;
