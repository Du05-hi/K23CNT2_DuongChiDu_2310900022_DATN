import dns from 'dns';
dns.setDefaultResultOrder('ipv4first');
import { startServer } from './server';

startServer();
