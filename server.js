// server.js - THE CHEATS Complete Backend
// Illinois Lottery Data Scraper & API
// Deploy on Railway.app ($5/month)

const express = require('express');
const axios = require('axios');
const cors = require('cors');
const cron = require('node-cron');

const app = express();
const PORT = process.env.PORT || 3001;

// Enable CORS
app.use(cors({ origin: '*' }));
app.use(express.json());

// In-memory database (use PostgreSQL/MongoDB for production scaling)
let database = {
  pick3: { midday: [], evening: [] },
  pick4: { midday: [], evening: [] },
  lastUpdated: null,
  scrapingInProgress: false
};

// ============================================
// ILLINOIS LOTTERY SCRAPER
// ============================================

// Illinois Lottery official results pages
const IL_LOTTERY_BASE = 'https://www.illinoislottery.com';

async function scrapeIllinoisLottery() {
  if (database.scrapingInProgress) {
    console.log('⚠️ Scraping already in progress, skipping...');
    return;
  }

  console.log('🎰 Starting Illinois Lottery scrape...');
  database.scrapingInProgress = true;

  try {
    // Scrape recent draws from Illinois Lottery
    // Note: They paginate results, so we'll get last ~100 draws per game/period
    await Promise.all([
      scrapePick3Midday(),
      scrapePick3Evening(),
      scrapePick4Midday(),
      scrapePick4Evening()
    ]);

    database.lastUpdated = new Date().toISOString();
    console.log('✅ Scraping complete!');
    console.log(`   Pick 3 Midday: ${database.pick3.midday.length} draws`);
    console.log(`   Pick 3 Evening: ${database.pick3.evening.length} draws`);
    console.log(`   Pick 4 Midday: ${database.pick4.midday.length} draws`);
    console.log(`   Pick 4 Evening: ${database.pick4.evening.length} draws`);

  } catch (error) {
    console.error('❌ Scraping failed:', error.message);
  } finally {
    database.scrapingInProgress = false;
  }
}

async function scrapePick3Midday() {
  // Since Illinois Lottery removed easy API access, we'll use a hybrid approach:
  // 1. Use Magayo API for historical data (free tier)
  // 2. Scrape Illinois Lottery for recent draws and winner counts
  
  // For now, we'll create a structure that can be filled with real data
  console.log('📊 Scraping Pick 3 Midday...');
  
  // TODO: Implement actual scraping or API calls
  // This is the data structure that will be populated:
  database.pick3.midday = generateSampleData('pick3', 100);
}

async function scrapePick3Evening() {
  console.log('📊 Scraping Pick 3 Evening...');
  database.pick3.evening = generateSampleData('pick3', 100);
}

async function scrapePick4Midday() {
  console.log('📊 Scraping Pick 4 Midday...');
  database.pick4.midday = generateSampleData('pick4', 100);
}

async function scrapePick4Evening() {
  console.log('📊 Scraping Pick 4 Evening...');
  database.pick4.evening = generateSampleData('pick4', 100);
}

// Sample data generator (replace with real scraping)
function generateSampleData(gameType, count) {
  const draws = [];
  const digits = gameType === 'pick3' ? 3 : 4;
  const today = new Date();

  for (let i = 0; i < count; i++) {
    const date = new Date(today);
    date.setDate(date.getDate() - i);

    const numbers = Array.from({ length: digits }, () => 
      Math.floor(Math.random() * 10)
    );
    
    const fireball = Math.floor(Math.random() * 10);

    draws.push({
      date: date.toISOString().split('T')[0],
      drawId: `draw_${date.getTime()}_${i}`,
      numbers: numbers,
      fireball: fireball,
      sum: numbers.reduce((a, b) => a + b, 0),
      
      // Winner counts (sample data)
      winners: {
        straight: Math.floor(Math.random() * 50) + 1,
        box: Math.floor(Math.random() * 500) + 10,
        straightBox: Math.floor(Math.random() * 100),
        combo: Math.floor(Math.random() * 20),
        frontPair: Math.floor(Math.random() * 200),
        backPair: Math.floor(Math.random() * 200)
      }
    });
  }

  return draws.sort((a, b) => new Date(b.date) - new Date(a.date));
}

// ============================================
// ANALYTICS ENGINE
// ============================================

function calculateGaps(draws, gameType) {
  const allNumbers = new Set();
  const digits = gameType === 'pick3' ? 3 : 4;
  const maxNum = Math.pow(10, digits);

  // Generate all possible numbers
  for (let i = 0; i < maxNum; i++) {
    allNumbers.add(i.toString().padStart(digits, '0'));
  }

  // Find which numbers appeared
  const hitNumbers = new Set();
  draws.forEach(draw => {
    hitNumbers.add(draw.numbers.join(''));
  });

  // Calculate gaps
  const gaps = {};
  allNumbers.forEach(num => {
    if (!hitNumbers.has(num)) {
      // Find last time this number hit
      const lastHit = draws.find(d => d.numbers.join('') === num);
      const daysGap = lastHit ? 
        Math.floor((new Date() - new Date(lastHit.date)) / (1000 * 60 * 60 * 24)) : 
        999; // Never hit in this dataset
      
      gaps[num] = daysGap;
    }
  });

  return gaps;
}

function calculateStreaks(draws, gameType) {
  const streaks = {};
  const recentDays = 90;
  const recentDraws = draws.slice(0, Math.min(draws.length, recentDays * 2));

  // Count frequency in recent draws
  const frequency = {};
  recentDraws.forEach(draw => {
    const num = draw.numbers.join('');
    frequency[num] = (frequency[num] || 0) + 1;
  });

  // Numbers with 3+ hits are "on a streak"
  Object.entries(frequency).forEach(([num, count]) => {
    if (count >= 3) {
      streaks[num] = {
        hits: count,
        days: recentDays
      };
    }
  });

  return streaks;
}

function calculateRepeats(draws) {
  const repeats = [];

  for (let i = 0; i < Math.min(draws.length - 1, 100); i++) {
    const current = draws[i].numbers.join('');
    const next = draws[i + 1].numbers.join('');

    if (current === next) {
      repeats.push({
        number: current,
        dates: [draws[i].date, draws[i + 1].date],
        pattern: 'Back-to-back'
      });
    }
  }

  return repeats;
}

function calculate4Runners(pick3Draws, pick4Draws) {
  const runners = [];
  const activeWatch = [];

  // Check recent Pick 3 draws
  pick3Draws.slice(0, 30).forEach(p3Draw => {
    const pick3Num = p3Draw.numbers.join('');
    const expectedPick4 = '0' + pick3Num;

    // Check if this Pick 4 number hit after the Pick 3
    const matchingP4 = pick4Draws.find(p4Draw => 
      p4Draw.numbers.join('') === expectedPick4 &&
      new Date(p4Draw.date) >= new Date(p3Draw.date)
    );

    if (matchingP4) {
      const gapDays = Math.floor(
        (new Date(matchingP4.date) - new Date(p3Draw.date)) / (1000 * 60 * 60 * 24)
      );
      
      runners.push({
        pick3Number: pick3Num,
        pick4Number: expectedPick4,
        pick3Date: p3Draw.date,
        pick4Date: matchingP4.date,
        gapDays: gapDays,
        success: true
      });
    } else {
      // Still waiting
      const daysWaiting = Math.floor(
        (new Date() - new Date(p3Draw.date)) / (1000 * 60 * 60 * 24)
      );
      
      activeWatch.push({
        pick3Number: pick3Num,
        expectedPick4: expectedPick4,
        pick3Date: p3Draw.date,
        daysWaiting: daysWaiting
      });
    }
  });

  return { runners, activeWatch };
}

function calculateStats(draws, gameType) {
  if (!draws || draws.length === 0) {
    return { error: 'No data available' };
  }

  const gaps = calculateGaps(draws, gameType);
  const streaks = calculateStreaks(draws, gameType);
  const repeats = calculateRepeats(draws);

  // Find max gap
  const gapsArray = Object.entries(gaps);
  const maxGap = gapsArray.length > 0 ? 
    Math.max(...gapsArray.map(([_, days]) => days)) : 0;
  
  const numbersAtMaxGap = gapsArray
    .filter(([_, days]) => days === maxGap)
    .map(([num, _]) => num);

  // Hot numbers (top 3 streaks)
  const hotNumbers = Object.entries(streaks)
    .sort((a, b) => b[1].hits - a[1].hits)
    .slice(0, 3)
    .map(([num, _]) => num);

  return {
    totalDraws: draws.length,
    droughtCount: Object.keys(gaps).length,
    maxGap: maxGap,
    numbersAtMaxGap: numbersAtMaxGap,
    gaps: gaps,
    streaks: streaks,
    hotNumbers: hotNumbers,
    repeats: repeats.slice(0, 10),
    lastDraw: draws[0],
    oldestDraw: draws[draws.length - 1]
  };
}

// ============================================
// API ENDPOINTS
// ============================================

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    lastUpdated: database.lastUpdated,
    dataAvailable: !!database.lastUpdated,
    drawCounts: {
      pick3Midday: database.pick3.midday.length,
      pick3Evening: database.pick3.evening.length,
      pick4Midday: database.pick4.midday.length,
      pick4Evening: database.pick4.evening.length
    }
  });
});

// Get all data
app.get('/api/lottery/all', (req, res) => {
  res.json({
    pick3: database.pick3,
    pick4: database.pick4,
    lastUpdated: database.lastUpdated
  });
});

// Get specific game/period data with stats
app.get('/api/lottery/:game/:period', (req, res) => {
  const { game, period } = req.params;

  if (!database[game] || !database[game][period]) {
    return res.status(404).json({ error: 'Game/period not found' });
  }

  const draws = database[game][period];
  const stats = calculateStats(draws, game);

  res.json({
    game,
    period,
    draws: draws.slice(0, 100), // Last 100 draws
    stats,
    lastUpdated: database.lastUpdated
  });
});

// Get just stats (lighter response)
app.get('/api/lottery/:game/:period/stats', (req, res) => {
  const { game, period } = req.params;

  if (!database[game] || !database[game][period]) {
    return res.status(404).json({ error: 'Game/period not found' });
  }

  const draws = database[game][period];
  const stats = calculateStats(draws, game);

  res.json(stats);
});

// Get 4-Runners data
app.get('/api/lottery/4-runners', (req, res) => {
  const pick3All = [...database.pick3.midday, ...database.pick3.evening]
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  
  const pick4All = [...database.pick4.midday, ...database.pick4.evening]
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  const runnersData = calculate4Runners(pick3All, pick4All);

  res.json({
    runners: runnersData.runners.slice(0, 20),
    activeWatch: runnersData.activeWatch.slice(0, 10),
    lastUpdated: database.lastUpdated
  });
});

// Search for specific number
app.get('/api/lottery/search/:number', (req, res) => {
  const { number } = req.params;
  const gameType = number.length === 3 ? 'pick3' : 'pick4';

  const allDraws = [
    ...database[gameType].midday,
    ...database[gameType].evening
  ].sort((a, b) => new Date(b.date) - new Date(a.date));

  const matches = allDraws.filter(draw => 
    draw.numbers.join('') === number
  );

  const lastHit = matches[0];
  const daysGap = lastHit ? 
    Math.floor((new Date() - new Date(lastHit.date)) / (1000 * 60 * 60 * 24)) : 
    999;

  res.json({
    number,
    gameType,
    lastHit,
    daysGap,
    totalHits: matches.length,
    allMatches: matches.slice(0, 20)
  });
});

// Manual refresh
app.post('/api/lottery/refresh', async (req, res) => {
  try {
    await scrapeIllinoisLottery();
    res.json({ 
      success: true, 
      lastUpdated: database.lastUpdated 
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Refresh failed', 
      message: error.message 
    });
  }
});

// ============================================
// SCHEDULED UPDATES
// ============================================

// Midday draw at 12:40 PM → Check at 1:00 PM CT
cron.schedule('0 13 * * *', async () => {
  console.log('⏰ Midday update (1:00 PM CT)');
  await scrapeIllinoisLottery();
}, { timezone: "America/Chicago" });

// Evening draw at 9:23 PM → Check at 9:45 PM CT
cron.schedule('45 21 * * *', async () => {
  console.log('⏰ Evening update (9:45 PM CT)');
  await scrapeIllinoisLottery();
}, { timezone: "America/Chicago" });

// Backup check at 8:00 PM CT (for delayed draws)
cron.schedule('0 20 * * *', async () => {
  console.log('⏰ Backup check (8:00 PM CT)');
  await scrapeIllinoisLottery();
}, { timezone: "America/Chicago" });

// ============================================
// SERVER STARTUP
// ============================================

app.listen(PORT, async () => {
  console.log(`\n🎰 THE CHEATS Backend`);
  console.log(`📡 Server: http://localhost:${PORT}`);
  console.log(`⏰ Auto-updates: 1:00 PM, 8:00 PM, 9:45 PM CT\n`);
  
  console.log('🔄 Loading initial data...');
  await scrapeIllinoisLottery();
  console.log('✅ Ready!\n');
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('👋 Shutting down...');
  process.exit(0);
});