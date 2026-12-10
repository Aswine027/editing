import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, Project } from './models.js';

await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/frameflow');
await Promise.all([User.deleteMany({}), Project.deleteMany({})]);

const password = await bcrypt.hash('Aswin@2005', 10);
const [admin, client, arun, priya] = await User.insertMany([
    { name: 'Aswin', email: 'aswineswaran35@gmail.com', password, role: 'admin', phone: '919000000001' },
    { name: 'Demo Client', email: 'client@frameflow.test', password, role: 'client', phone: '919000000002' },
    { name: 'Arun Editor', email: 'arun@frameflow.test', password, role: 'editor', phone: '919000000003', emailVerified: true },
    { name: 'Priya Editor', email: 'priya@frameflow.test', password, role: 'editor', phone: '919000000004', emailVerified: true }
]);

await Project.insertMany([
    { name: 'Brand Reel — July', clientName: 'Northstar Foods', footageLink: 'https://drive.google.com/', referenceLink: 'https://youtube.com/', amount: 6500, description: 'Create a fast, energetic 30-second brand reel with clean motion cuts and captions.', deadline: new Date(Date.now() + 4 * 86400000), status: 'Open', createdBy: admin._id },
    { name: 'Podcast Launch Teaser', clientName: 'Studio 11', footageLink: 'https://drive.google.com/', referenceLink: 'https://youtube.com/', amount: 4200, description: 'Turn interview excerpts into a polished 45-second launch teaser.', deadline: new Date(Date.now() + 7 * 86400000), status: 'Open', createdBy: client._id },
    { name: 'Founder Story Edit', clientName: 'Lumina Labs', footageLink: 'https://drive.google.com/', referenceLink: 'https://youtube.com/', amount: 8000, description: 'A cinematic 90-second founder story with tasteful music and branded titles.', deadline: new Date(Date.now() + 6 * 86400000), status: 'In Progress', createdBy: admin._id, assignedEditor: arun._id }
]);

console.log('Seed complete. Admin login: aswineswaran35@gmail.com / Aswin@2005');
await mongoose.disconnect();
