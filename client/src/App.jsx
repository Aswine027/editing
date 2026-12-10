import { useEffect, useState } from 'react';

const api = async (path, options = {}) => {
    const token = localStorage.getItem('frameflow_token');
    const headers = options.headers ? { ...options.headers } : {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const response = await fetch(path, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Request failed');
    return data;
};

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value || 0);
const statusClass = (status) => status?.toLowerCase().replaceAll(' ', '-');

function Login({ onLogin }) {
    const [role, setRole] = useState('admin');
    const [form, setForm] = useState({ email: 'aswineswaran35@gmail.com', password: 'Aswin@2005' });
    const [error, setError] = useState('');

    const selectRole = (nextRole) => {
        setRole(nextRole);
        setError('');
        setForm(nextRole === 'admin'
            ? { email: 'aswineswaran35@gmail.com', password: 'Aswin@2005' }
            : { email: 'arun@frameflow.test', password: 'Password123!' });
    };

    const submit = async (event) => {
        event.preventDefault();
        setError('');
        try {
            const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ ...form, role }) });
            localStorage.setItem('frameflow_token', data.token);
            localStorage.setItem('frameflow_user', JSON.stringify(data.user));
            onLogin(data.user);
        } catch (err) { setError(err.message); }
    };

    return <div className="login-shell">
        <section className="login-visual"><div className="brand-mark">F</div><div><p className="eyebrow">PRIVATE CREATOR NETWORK</p><h1>Great edits deserve<br />a great workflow.</h1><p>Claim, create, review and get paid — all in one focused workspace.</p></div></section>
        <section className="login-panel">
            <form className="login-card" onSubmit={submit}>
                <div className="mobile-brand"><span className="brand-mark small">F</span><strong>FrameFlow</strong></div>
                <p className="eyebrow">WELCOME BACK</p><h2>Sign in to your workspace</h2>
                <div className="role-selector" aria-label="Account type">
                    <button type="button" className={role === 'admin' ? 'active' : ''} onClick={() => selectRole('admin')}><span>♙</span> Admin</button>
                    <button type="button" className={role === 'editor' ? 'active' : ''} onClick={() => selectRole('editor')}><span>▶</span> Editor</button>
                </div>
                {error && <div className="alert">{error}</div>}
                <label>Email address<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
                <label>Password<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></label>
                <button className="primary full" type="submit">Sign in <span>→</span></button>
                <p className="login-hint">Invite-only workspace · For help, contact your agency admin</p>
            </form>
        </section>
    </div>;
}

function Shell({ user, onLogout, page, onNavigate, children }) {
    const [dark, setDark] = useState(false);
    useEffect(() => { document.body.className = dark ? 'dark' : ''; }, [dark]);
    const navItems = user.role === 'admin'
        ? [['dashboard', '◫', 'Dashboard'], ['projects', '▣', 'Projects'], ['review', '✓', 'Review queue'], ['editors', '♙', 'Editors'], ['payments', '₹', 'Payments'], ['settings', '⚙', 'Admin details']]
        : user.role === 'editor'
            ? [['marketplace', '◫', 'Marketplace'], ['projects', '▣', 'My projects'], ['wallet', '◉', 'Wallet']]
            : [['dashboard', '◫', 'Dashboard'], ['projects', '▣', 'Projects'], ['review', '✓', 'Approvals']];
    return <div className="app-shell">
        <aside className="sidebar">
            <div className="brand"><span className="brand-mark small">F</span><strong>FrameFlow</strong></div>
            <nav>
                {navItems.map(([key, icon, label]) => <button key={key} className={page === key ? 'active' : ''} onClick={() => onNavigate(key)}><span>{icon}</span>{label}</button>)}
            </nav>
            <div className="sidebar-bottom">
                <button className="theme-button" onClick={() => setDark(!dark)}>{dark ? '☀' : '◐'} <span>{dark ? 'Light mode' : 'Dark mode'}</span></button>
                <div className="profile"><div className="avatar">{user.name?.charAt(0)}</div><div><strong>{user.name}</strong><small>{user.role}</small></div><button onClick={onLogout} title="Log out">↪</button></div>
            </div>
        </aside>
        <main className="main">{children}</main>
    </div>;
}

function Header({ title, subtitle, action }) {
    return <header className="topbar"><div><p className="eyebrow">FRAMEFLOW WORKSPACE</p><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action}</header>;
}

function ProjectCard({ project, onClaim, onSubmit, submitting }) {
    const [link, setLink] = useState('');
    return <article className="project-card">
        <div className="card-head"><span className={`status ${statusClass(project.status)}`}>{project.status}</span><strong>{money(project.amount)}</strong></div>
        <p className="client-name">{project.clientName}</p><h3>{project.name}</h3><p className="description">{project.description}</p>
        <div className="project-meta"><span>◷ Due {new Date(project.deadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span><span>▶ Reference</span></div>
        {project.status === 'Open' && onClaim && <button className="primary full" onClick={() => onClaim(project)}>Claim project <span>→</span></button>}
        {(project.status === 'In Progress' || project.status === 'Revision Requested' || project.status === 'Submitted') && onSubmit && <div className="submit-row">
            <input aria-label="Final link" placeholder="Drive or YouTube link" value={link} onChange={(e) => setLink(e.target.value)} />
            <button className="primary" disabled={submitting} onClick={() => onSubmit(project, link)}>Submit</button>
        </div>}
    </article>;
}

function EditorView({ onBusy, page }) {
    const [projects, setProjects] = useState([]);
    const [wallet, setWallet] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [activeFilter, setActiveFilter] = useState('All');

    const load = async () => {
        try {
            setProjects(await api('/api/projects'));
            setWallet(await api('/api/wallet'));
        } catch (e) { setError(e.message); }
    };
    useEffect(() => { load(); }, []);

    const claim = async (project) => {
        onBusy(true);
        try { await api(`/api/projects/${project._id}/claim`, { method: 'POST', body: '{}' }); await load(); }
        catch (e) { setError(e.message); }
        finally { onBusy(false); }
    };
    const submit = async (project, link) => {
        setSubmitting(true);
        try { await api(`/api/projects/${project._id}/submissions`, { method: 'POST', body: JSON.stringify({ link }) }); await load(); }
        catch (e) { setError(e.message); }
        finally { setSubmitting(false); }
    };
    const receive = async (payout) => {
        try { await api(`/api/payouts/${payout._id}/received`, { method: 'POST', body: '{}' }); await load(); }
        catch (e) { setError(e.message); }
    };

    const openProjects = projects.filter((project) => project.status === 'Open');
    const mine = projects.filter((project) => project.status !== 'Open');
    const filteredProjects = activeFilter === 'All'
        ? mine
        : activeFilter === 'Submitted'
            ? mine.filter((project) => ['Submitted', 'Revision Requested'].includes(project.status))
            : mine.filter((project) => project.status === activeFilter);

    return <>
        {error && <div className="alert page-alert">{error}</div>}
        {page === 'marketplace' && <>
            <Header title="Project marketplace" subtitle="Choose from the latest available editing projects." />
            <div className="market-summary">
                <div><small>Available projects</small><strong>{openProjects.length}</strong></div>
                <div><small>My active work</small><strong>{mine.filter((project) => project.status !== 'Completed').length}</strong></div>
                <div><small>Completed</small><strong>{mine.filter((project) => project.status === 'Completed').length}</strong></div>
            </div>
            <div className="section-head"><div><p className="eyebrow">AVAILABLE NOW</p><h2>Open projects <span>{openProjects.length}</span></h2></div></div>
            <div className="project-grid">{openProjects.map((project) => <ProjectCard key={project._id} project={project} onClaim={claim} />)}{openProjects.length === 0 && <div className="empty">No open projects right now.</div>}</div>
        </>}
        {page === 'projects' && <>
            <Header title="Projects" subtitle="Create, edit and track every editing assignment." />
            <div className="section-head"><div><p className="eyebrow">PROJECT PIPELINE</p><h2>All projects <span>{projects.length}</span></h2></div></div>
            <div className="table-card"><table><thead><tr><th>Project</th><th>Client</th><th>Amount</th><th>Status</th><th>Deadline</th></tr></thead><tbody>{projects.map((project) => <tr key={project._id}><td><strong>{project.name}</strong><small>{project.assignedEditor?.name || 'Not assigned'}</small></td><td>{project.clientName}</td><td>{money(project.amount)}</td><td><span className={`status ${statusClass(project.status)}`}>{project.status}</span></td><td>{new Date(project.deadline).toLocaleDateString()}</td></tr>)}</tbody></table></div>
        </>}
        {page === 'wallet' && <>
            <Header title="Wallet & payments" subtitle="Track approved earnings and confirm payouts." />
            {wallet && <>
                <div className="wallet-grid">
                    <div className="balance-card"><small>Available balance</small><strong>{money(wallet.balance)}</strong><div>✓ Updated in real time</div></div>
                    <div className="wallet-summary">
                        <small>Credits</small><strong>{money(wallet.transactions.filter((item) => item.type === 'credit').reduce((sum, item) => sum + item.amount, 0))}</strong>
                        <small>Payouts received</small><strong>{money(wallet.transactions.filter((item) => item.type === 'payout').reduce((sum, item) => sum + item.amount, 0))}</strong>
                    </div>
                </div>
                <div className="section-head"><div><p className="eyebrow">PAYMENT HISTORY</p><h2>Transactions</h2></div></div>
                <div className="table-card"><table><thead><tr><th>Date</th><th>Project / type</th><th>Amount</th><th>Status</th></tr></thead><tbody>{wallet.transactions.map((item) => <tr key={item._id}><td>{new Date(item.createdAt).toLocaleDateString()}</td><td>{item.project?.name || (item.type === 'payout' ? 'Manual payout' : 'Wallet credit')}</td><td>{money(item.amount)}</td><td><span className={`status ${item.type === 'credit' ? 'completed' : 'approved'}`}>{item.type}</span></td></tr>)}</tbody></table></div>
                <div className="section-head"><div><p className="eyebrow">PAYOUT SCREENSHOTS</p><h2>Payment records</h2></div></div>
                <div className="payment-list">{wallet.payments.map((payment) => <div className="payment-row" key={payment._id}><img src={payment.screenshotUrl} alt="Payment screenshot" /><div><strong>{money(payment.amount)}</strong><small>{payment.status === 'received' ? 'Received' : 'Pending confirmation'}</small></div>{payment.status === 'pending' && <button className="secondary" onClick={() => receive(payment)}>Payment received</button>}</div>)}</div>
            </>}
        </>}
    </>;
}

function AdminView({ onBusy, page, user, onUserUpdate }) {
    const [projects, setProjects] = useState([]); const [submissions, setSubmissions] = useState([]); const [editors, setEditors] = useState([]); const [payments, setPayments] = useState([]); const [dashboard, setDashboard] = useState(null); const [showForm, setShowForm] = useState(false); const [error, setError] = useState('');
    const [form, setForm] = useState({ name: '', clientName: '', footageLink: '', referenceLink: '', amount: '', description: '', deadline: '' });
    const [profile, setProfile] = useState({ name: user?.name || '', email: user?.email || '', phone: user?.phone || '' });
    const [profileStatus, setProfileStatus] = useState('');
    const load = async () => { try { setProjects(await api('/api/projects')); setSubmissions(await api('/api/submissions')); setEditors(await api('/api/admin/editors')); setPayments(await api('/api/admin/payments')); setDashboard(await api('/api/admin/dashboard')); const me = await api('/api/me'); setProfile({ name: me.name || '', email: me.email || '', phone: me.phone || '' }); } catch (e) { setError(e.message); } };
    useEffect(() => { load(); }, []);
    const createProject = async (e) => { e.preventDefault(); onBusy(true); try { await api('/api/projects', { method: 'POST', body: JSON.stringify({ ...form, amount: Number(form.amount) }) }); setShowForm(false); setForm({ name: '', clientName: '', footageLink: '', referenceLink: '', amount: '', description: '', deadline: '' }); await load(); } catch (e) { setError(e.message); } finally { onBusy(false); } };
    const review = async (submission, action) => { const comment = action === 'revision' ? window.prompt('Revision instructions') : ''; if (action === 'revision' && !comment) return; try { await api(`/api/submissions/${submission._id}/review`, { method: 'PATCH', body: JSON.stringify({ action, comment }) }); await load(); } catch (e) { setError(e.message); } };
    const approveClient = async (submission) => { try { await api(`/api/projects/${submission.project._id}/client-approve`, { method: 'POST', body: '{}' }); await load(); } catch (e) { setError(e.message); } };
    const createEditor = async () => { const name = window.prompt('Editor name'); if (!name) return; const email = window.prompt('Editor email'); if (!email) return; try { await api('/api/admin/editors', { method: 'POST', body: JSON.stringify({ name, email }) }); await load(); } catch (e) { setError(e.message); } };
    const uploadPayout = async (editorId) => { const amount = window.prompt('Payout amount'); if (!amount) return; const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*'; input.onchange = async () => { if (!input.files[0]) return; const body = new FormData(); body.append('editorId', editorId); body.append('amount', amount); body.append('screenshot', input.files[0]); try { await api('/api/admin/payouts', { method: 'POST', body }); await load(); } catch (e) { setError(e.message); } }; input.click(); };
    const saveProfile = async (event) => {
        event.preventDefault();
        setProfileStatus('Saving…');
        try {
            const updated = await api('/api/me', { method: 'PATCH', body: JSON.stringify(profile) });
            const nextUser = { id: updated._id, name: updated.name, email: updated.email, role: updated.role };
            localStorage.setItem('frameflow_user', JSON.stringify(nextUser));
            onUserUpdate(nextUser);
            setProfileStatus('Admin details saved successfully.');
        } catch (e) { setProfileStatus(e.message); }
    };
    const testNotifications = async () => {
        setProfileStatus('Sending test notification…');
        try {
            const result = await api('/api/admin/notifications/test', { method: 'POST', body: '{}' });
            setProfileStatus(`Test sent to ${result.email}${result.phone ? ` and ${result.phone}` : ''}.`);
        } catch (e) { setProfileStatus(e.message); }
    };
    return <>
        {error && <div className="alert page-alert">{error}</div>}
        {page === 'dashboard' && <>
            <Header title={`Good afternoon, ${user?.name || 'Admin'}`} subtitle="A complete overview of projects, reviews and team activity." action={<button className="primary" onClick={() => setShowForm(true)}>+ New project</button>} />
            {dashboard && <div className="stats">{Object.entries(dashboard.statuses).map(([name, count]) => <div className="stat" key={name}><small>{name}</small><strong>{count}</strong><span>projects</span></div>)}</div>}
            <div className="overview-grid"><article><p className="eyebrow">PROJECTS</p><h3>{projects.length}</h3><span>Total projects</span></article><article><p className="eyebrow">REVIEWS</p><h3>{submissions.length}</h3><span>Submission records</span></article><article><p className="eyebrow">EDITORS</p><h3>{editors.length}</h3><span>Registered freelancers</span></article></div>
            <div className="section-head"><div><p className="eyebrow">RECENT PROJECTS</p><h2>Latest activity</h2></div></div>
            <div className="table-card"><table><thead><tr><th>Project</th><th>Client</th><th>Amount</th><th>Status</th></tr></thead><tbody>{projects.slice(0, 5).map((project) => <tr key={project._id}><td><strong>{project.name}</strong></td><td>{project.clientName}</td><td>{money(project.amount)}</td><td><span className={`status ${statusClass(project.status)}`}>{project.status}</span></td></tr>)}</tbody></table></div>
        </>}
        {page === 'projects' && <>
            <Header title="Projects" subtitle="Create, edit and track every editing assignment." />
            <div className="section-head"><div><p className="eyebrow">PROJECT PIPELINE</p><h2>All projects <span>{projects.length}</span></h2></div></div>
            <div className="table-card"><table><thead><tr><th>Project</th><th>Client</th><th>Amount</th><th>Status</th><th>Deadline</th></tr></thead><tbody>{projects.map((project) => <tr key={project._id}><td><strong>{project.name}</strong><small>{project.assignedEditor?.name || 'Not assigned'}</small></td><td>{project.clientName}</td><td>{money(project.amount)}</td><td><span className={`status ${statusClass(project.status)}`}>{project.status}</span></td><td>{new Date(project.deadline).toLocaleDateString()}</td></tr>)}</tbody></table></div>
        </>}
        {page === 'wallet' && <>
            <Header title="Wallet & payments" subtitle="Track approved earnings and confirm payouts." />
            {wallet && <>
                <div className="wallet-grid">
                    <div className="balance-card"><small>Available balance</small><strong>{money(wallet.balance)}</strong><div>✓ Updated in real time</div></div>
                    <div className="wallet-summary">
                        <small>Credits</small><strong>{money(wallet.transactions.filter((item) => item.type === 'credit').reduce((sum, item) => sum + item.amount, 0))}</strong>
                        <small>Payouts received</small><strong>{money(wallet.transactions.filter((item) => item.type === 'payout').reduce((sum, item) => sum + item.amount, 0))}</strong>
                    </div>
                </div>
                <div className="section-head"><div><p className="eyebrow">PAYMENT HISTORY</p><h2>Transactions</h2></div></div>
                <div className="table-card"><table><thead><tr><th>Date</th><th>Project / type</th><th>Amount</th><th>Status</th></tr></thead><tbody>{wallet.transactions.map((item) => <tr key={item._id}><td>{new Date(item.createdAt).toLocaleDateString()}</td><td>{item.project?.name || (item.type === 'payout' ? 'Manual payout' : 'Wallet credit')}</td><td>{money(item.amount)}</td><td><span className={`status ${item.type === 'credit' ? 'completed' : 'approved'}`}>{item.type}</span></td></tr>)}</tbody></table></div>
                <div className="section-head"><div><p className="eyebrow">PAYOUT SCREENSHOTS</p><h2>Payment records</h2></div></div>
                <div className="payment-list">{wallet.payments.map((payment) => <div className="payment-row" key={payment._id}><img src={payment.screenshotUrl} alt="Payment screenshot" /><div><strong>{money(payment.amount)}</strong><small>{payment.status === 'received' ? 'Received' : 'Pending confirmation'}</small></div>{payment.status === 'pending' && <button className="secondary" onClick={() => receive(payment)}>Payment received</button>}</div>)}</div>
            </>}
        </>}
    </>;
}

function ClientView({ page }) {
    const [projects, setProjects] = useState([]); const [submissions, setSubmissions] = useState([]); const [showForm, setShowForm] = useState(false); const [form, setForm] = useState({ name: '', clientName: '', footageLink: '', referenceLink: '', amount: '', description: '', deadline: '' });
    const load = async () => { setProjects(await api('/api/projects')); setSubmissions(await api('/api/submissions')); };
    useEffect(() => { load(); }, []);
    const createProject = async (e) => { e.preventDefault(); await api('/api/projects', { method: 'POST', body: JSON.stringify({ ...form, amount: Number(form.amount) }) }); setShowForm(false); await load(); };
    const approve = async (submission) => { await api(`/api/projects/${submission.project._id}/client-approve`, { method: 'POST', body: '{}' }); await load(); };
    const waiting = submissions.filter((item) => item.status === 'Approved');
    return <>
        {page === 'dashboard' && <><Header title="Client dashboard" subtitle="Overview of posted projects and approval activity." action={<button className="primary" onClick={() => setShowForm(true)}>+ Post project</button>} /><div className="stats"><div className="stat"><small>Projects posted</small><strong>{projects.length}</strong><span>total</span></div><div className="stat"><small>Waiting approval</small><strong>{waiting.length}</strong><span>submissions</span></div><div className="stat"><small>Completed</small><strong>{projects.filter((p) => p.status === 'Completed').length}</strong><span>projects</span></div></div><div className="section-head"><div><p className="eyebrow">RECENT PROJECTS</p><h2>Latest projects</h2></div></div><div className="project-grid">{projects.slice(0, 6).map((project) => <ProjectCard key={project._id} project={project} />)}</div></>}
        {page === 'projects' && <><Header title="My projects" subtitle="Post work and monitor project progress." action={<button className="primary" onClick={() => setShowForm(true)}>+ Post project</button>} />
            {showForm && <form className="project-form" onSubmit={createProject}><div className="form-title"><h2>Post project</h2><button type="button" onClick={() => setShowForm(false)}>×</button></div><div className="form-grid">{[['name', 'Project name'], ['clientName', 'Client name'], ['footageLink', 'Footage link'], ['referenceLink', 'Reference link'], ['amount', 'Budget']].map(([key, label]) => <label key={key}>{label}<input required type={key === 'amount' ? 'number' : 'text'} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}<label>Deadline<input required type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} /></label><label className="wide">Description<textarea required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label></div><button className="primary">Publish project</button></form>}
            <div className="project-grid">{projects.map((project) => <ProjectCard key={project._id} project={project} />)}{projects.length === 0 && <div className="empty">No projects posted yet.</div>}</div>
        </>}
        {page === 'review' && <><Header title="Approval queue" subtitle="Review admin-approved videos and release them as complete." /><div className="project-grid">{waiting.map((submission) => <article className="review-card" key={submission._id}><span className="status submitted">Ready for approval</span><h3>{submission.project?.name}</h3><p className="description">Submitted by {submission.editor?.name}</p><a className="video-link" href={submission.link} target="_blank" rel="noreferrer">Open final video ↗</a><button className="primary full" onClick={() => approve(submission)}>Approve final video</button></article>)}{waiting.length === 0 && <div className="empty">No videos are waiting for client approval.</div>}</div></>}
    </>;
}

export default function App() {
    const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('frameflow_user')); } catch { return null; } });
    const [busy, setBusy] = useState(false);
    const [page, setPage] = useState(() => {
        if (typeof window === 'undefined') return 'dashboard';
        const saved = window.location.hash.replace('#/', '').replace('#', '');
        return saved || 'dashboard';
    });
    useEffect(() => {
        if (user?.role === 'editor' && (page === 'dashboard' || !page)) setPage('marketplace');
    }, [user, page]);
    const navigate = (nextPage) => { setPage(nextPage); window.location.hash = `/${nextPage}`; };
    const logout = () => { localStorage.removeItem('frameflow_token'); localStorage.removeItem('frameflow_user'); setUser(null); };
    if (!user) return <Login onLogin={(nextUser) => { setUser(nextUser); setPage(nextUser.role === 'editor' ? 'marketplace' : 'dashboard'); }} />;
    return <Shell user={user} onLogout={logout} page={page} onNavigate={navigate}>{busy && <div className="busy">Working…</div>}{user.role === 'admin' && <AdminView onBusy={setBusy} page={page} user={user} onUserUpdate={setUser} />} {user.role === 'editor' && <EditorView onBusy={setBusy} page={page} />} {user.role === 'client' && <ClientView page={page} />}</Shell>;
}
