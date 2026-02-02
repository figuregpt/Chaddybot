// content.js - Chaddy Bot Twitter/X Content Script

// Default configuration values
const defaultConfig = {
  apiCooldownSeconds: 5,
  maxRepliesPerSession: 20,
  maxRepliesPerDay: 50,
  likeOption: 'all', // 'all', 'replied', 'none'
  replyToReplies: false, // Whether to reply to tweets that are replies
  replyMode: 'ai', // 'ai' = let AI decide, 'all' = reply to everything
  autoFollowEnabled: true,
  minFollowers: 100,
  minMutualFollowers: 5,
  analysisPrompt: "you are a solana degen whos been in crypto since 2021. decide if this tweet deserves a reply. say YES to: alpha, market takes, project discussions, genuine questions, good memes. say NO to: giveaways, engagement bait, obvious shills, generic motivational posts, asking for follows/likes. be picky - only reply if a real trader would actually engage.",
  replyPrompt: "you are a crypto twitter user who trades memecoins. write a genuine reply to this tweet. be natural and conversational - sometimes agree, sometimes ask questions, sometimes joke, sometimes share your opinion. vary your style - not every reply needs slang. just be real. NEVER use emojis. NEVER act surprised or shocked. no periods at end, lowercase, under 140 chars.",
  sessionTweetPrompt: "you are a solana degen. write an original tweet about one of these: a hot take on crypto/market, something funny about degen life, an observation about ct (crypto twitter), memecoin culture. rules: all lowercase, no periods, no hashtags, under 200 chars. NEVER use emojis. NEVER act surprised or shocked. sound authentic not like a bot. use slang naturally when it fits."
};

// Scroll configuration
const scrollConfig = {
  scrollAmount: 5, // Pixels per scroll step
  scrollInterval: 10, // Milliseconds between scroll steps
  scrollPauseMin: 5000, // Minimum pause between scroll series
  scrollPauseMax: 10000, // Maximum pause between scroll series
  scrollSeriesMin: 300, // Minimum scroll distance per series
  scrollSeriesMax: 800, // Maximum scroll distance per series
};

// DOM selectors
const tweetSelectors = {
  tweetSelector: 'article[data-testid="tweet"]',
  replyButtonSelector: '[data-testid="reply"]',
  likeButtonSelector: '[data-testid="like"]',
  followButtonSelector: '[data-testid="userFollowIndicator"]',
  tweetComposeSelector: '[data-testid="tweetTextarea_0"]',
  tweetSubmitSelector: '[data-testid="tweetButton"]',
  userProfileStatsSelector: '[data-testid="userProfileHeader"]',
  profileImageSelector: '[data-testid^="UserAvatar-Container"], [data-testid="Tweet-User-Avatar"], a[role="link"] img, .r-18jsvk2, .css-9pa8cd'
};

// Active configuration - starts with defaults
let config = {...defaultConfig};

// API call timing
let MIN_API_WAIT_TIME = config.apiCooldownSeconds;
let lastApiCallTime = 0;
let apiCallCounter = 0;

// Inactivity tracking
let lastResponseTime = Date.now();
let inactivityTimer = null;
const INACTIVITY_TIMEOUT = 60000; // 60 seconds (increased for queue processing)

// Tweet tracking sets
let processedTweets = new Set();
let repliedToTweets = new Set();
let followedUsers = new Set();

// Tweet queue system - ensures every tweet is checked one by one
let tweetQueue = [];
let isProcessingQueue = false;
let queueProcessingPaused = false;

// Session data
let sessionData = {
  collectedTweets: [],
  analyzedTweets: [],
  respondedTweets: [],
  sessionTweet: "",
  sessionRepliesCount: 0,
  followedUsers: []
};

// Bot state
let botActive = false;

// Scroll state
let isScrolling = false;
let scrollInterval = null;
let scrollTarget = 0;
let currentScrollY = 0;

// Initialize when content script loads
initialize();

function initialize() {
  console.log("Chaddy Bot initialized");

  // Load existing session data and config
  chrome.storage.local.get(['twitterAiSession', 'botActive'], function(result) {
    if (result.twitterAiSession) {
      sessionData = result.twitterAiSession;
      processedTweets = new Set(sessionData.collectedTweets.map(t => t.id));
      repliedToTweets = new Set(sessionData.respondedTweets.map(t => t.id));

      // Initialize follower data if not present
      if (!sessionData.followedUsers) {
        sessionData.followedUsers = [];
      } else {
        followedUsers = new Set(sessionData.followedUsers);
      }

      // Initialize session replies count if not present
      if (sessionData.sessionRepliesCount === undefined) {
        sessionData.sessionRepliesCount = 0;
        saveSessionData();
      }
    }

    // Load bot status
    botActive = result.botActive === true;
    console.log(`Bot status on initialization: ${botActive ? 'Active' : 'Inactive'}`);

    // Load config then start if active
    loadConfig(function() {
      if (botActive) {
        startBot();
      }
      setupMessageListeners();
    });
  });
}

// Load config from chrome.storage.sync with fallback to local
function loadConfig(callback) {
  chrome.storage.sync.get(['botConfig'], function(result) {
    if (result.botConfig) {
      config = {...defaultConfig, ...result.botConfig};
      console.log("Loaded config from sync storage:", config);
      MIN_API_WAIT_TIME = config.apiCooldownSeconds;
      callback();
    } else {
      // Fallback to local storage
      chrome.storage.local.get(['botConfig'], function(localResult) {
        if (localResult.botConfig) {
          config = {...defaultConfig, ...localResult.botConfig};
          console.log("Loaded config from local storage:", config);
        } else {
          console.log("No config found, using defaults");
          chrome.storage.sync.set({botConfig: defaultConfig});
          chrome.storage.local.set({botConfig: defaultConfig});
        }
        MIN_API_WAIT_TIME = config.apiCooldownSeconds;
        callback();
      });
    }
  });
}

// Start the bot
function startBot() {
  console.log("Starting Chaddy Bot");
  botActive = true;

  // Set last response time to now
  lastResponseTime = Date.now();

  // Start inactivity checker
  startInactivityChecker();

  // Start auto-scrolling
  startAutoScrolling();

  // Start real-time tweet processing
  startRealTimeTweetProcessing();

  // Save bot status
  chrome.storage.local.set({botActive: true});
}

// Stop the bot
function stopBot() {
  console.log("Stopping Chaddy Bot");
  botActive = false;

  // Clear queue
  tweetQueue = [];
  isProcessingQueue = false;

  // Stop inactivity checker
  stopInactivityChecker();

  // Stop auto-scrolling
  isScrolling = false;
  if (scrollInterval) {
    clearInterval(scrollInterval);
    scrollInterval = null;
  }

  // Save bot status
  chrome.storage.local.set({botActive: false});
}

// Update configuration
function updateConfig(newConfig) {
  console.log("Updating configuration:", newConfig);
  config = {...defaultConfig, ...newConfig};
  MIN_API_WAIT_TIME = config.apiCooldownSeconds;

  // Restart scrolling if bot is active
  if (botActive && !isScrolling) {
    startAutoScrolling();
  }

  return true;
}

// Safe DOM element access
function getDOMElement(obj) {
  if (obj === undefined || obj === null) {
    return null;
  }

  try {
    if (typeof obj.querySelector !== 'function') {
      return null;
    }
    return obj;
  } catch (error) {
    console.error("Error accessing DOM element:", error);
    return null;
  }
}

// Safe querySelector wrapper
function safeQuerySelector(element, selector) {
  try {
    if (!element || typeof element.querySelector !== 'function') {
      return null;
    }
    return element.querySelector(selector);
  } catch (error) {
    console.error(`Error in safeQuerySelector('${selector}'):`, error);
    return null;
  }
}

// Start natural scrolling
function startAutoScrolling() {
  console.log("Auto-scrolling started");
  scheduleNextScrollSeries();
}

// Start inactivity checker
function startInactivityChecker() {
  console.log("Starting inactivity checker");
  stopInactivityChecker();

  // Check every 5 seconds
  inactivityTimer = setInterval(() => {
    if (!botActive) {
      stopInactivityChecker();
      return;
    }

    const currentTime = Date.now();
    const inactiveTime = currentTime - lastResponseTime;

    // If inactive for too long, refresh page
    if (inactiveTime > INACTIVITY_TIMEOUT) {
      console.log(`No response for ${Math.round(inactiveTime/1000)} seconds. Refreshing current page...`);
      refreshCurrentPage();
    } else {
      console.log(`Bot is active. Last response was ${Math.round(inactiveTime/1000)} seconds ago.`);
    }
  }, 5000);
}

// Stop inactivity checker
function stopInactivityChecker() {
  if (inactivityTimer) {
    console.log("Stopping inactivity checker");
    clearInterval(inactivityTimer);
    inactivityTimer = null;
  }
}

// Refresh current page on inactivity
function refreshCurrentPage() {
  console.log("Refreshing current page due to inactivity");
  window.location.reload();
}

// Schedule next scroll series - only scrolls when queue is empty
function scheduleNextScrollSeries() {
  if (!botActive) {
    console.log("Auto-scrolling paused because bot is inactive");
    return;
  }

  // Don't scroll if queue is being processed
  if (isProcessingQueue) {
    console.log(`Scroll paused: processing tweet`);
    setTimeout(scheduleNextScrollSeries, 2000);
    return;
  }

  // If queue has items, process them instead of scrolling
  if (tweetQueue.length > 0) {
    console.log(`Scroll paused: ${tweetQueue.length} tweets in queue`);
    processNextInQueue();
    return;
  }

  // Queue is empty - scroll quickly to find more tweets
  // Short wait time when looking for new content
  const waitTime = 1000 + Math.random() * 1000; // 1-2 seconds
  console.log(`Queue empty. Scrolling in ${Math.round(waitTime/1000)}s to find more tweets...`);

  setTimeout(() => {
    if (botActive && !isProcessingQueue && tweetQueue.length === 0) {
      startScrollSeries();
    } else if (tweetQueue.length > 0) {
      processNextInQueue();
    } else {
      scheduleNextScrollSeries();
    }
  }, waitTime);
}

// Start a scroll series
function startScrollSeries() {
  if (isScrolling || !botActive) return;

  // If tweets appeared in queue, process them instead
  if (tweetQueue.length > 0) {
    console.log("Scroll skipped - found tweets in queue");
    processNextInQueue();
    return;
  }

  // Random scroll distance
  const scrollDistance = Math.floor(scrollConfig.scrollSeriesMin + Math.random() * (scrollConfig.scrollSeriesMax - scrollConfig.scrollSeriesMin));
  scrollTarget = window.scrollY + scrollDistance;
  currentScrollY = window.scrollY;

  console.log(`Scrolling ${scrollDistance}px to find more tweets...`);

  isScrolling = true;
  performSmoothScroll();
}

// Perform smooth scroll animation
function performSmoothScroll() {
  if (!isScrolling || !botActive) {
    isScrolling = false;
    return;
  }

  // Check if reached target
  if (currentScrollY >= scrollTarget) {
    isScrolling = false;
    console.log(`Scroll complete at ${window.scrollY}px`);

    // Wait a moment for Twitter to load new tweets
    setTimeout(() => {
      if (!botActive) return;

      // Collect visible tweets into queue
      collectTweetsToQueue();

      // Start processing queue or schedule more scrolling
      if (tweetQueue.length > 0 && !isProcessingQueue) {
        console.log(`Found ${tweetQueue.length} tweets to process`);
        processNextInQueue();
      } else {
        console.log("No new tweets found, scrolling more...");
        scheduleNextScrollSeries();
      }
    }, 1500); // Wait 1.5s for Twitter to load content

    return;
  }

  // Scroll by small step
  currentScrollY += scrollConfig.scrollAmount;
  window.scrollTo({
    top: currentScrollY
  });

  // Update activity time while scrolling
  lastResponseTime = Date.now();

  // Collect tweets every 200 pixels while scrolling
  if (botActive && currentScrollY % 200 === 0) {
    collectTweetsToQueue();
    // If we found tweets, stop scrolling and process them
    if (tweetQueue.length > 0) {
      isScrolling = false;
      console.log(`Found ${tweetQueue.length} tweets while scrolling, stopping to process`);
      processNextInQueue();
      return;
    }
  }

  // Schedule next scroll step
  setTimeout(performSmoothScroll, scrollConfig.scrollInterval);
}

// Setup message listeners
function setupMessageListeners() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "getSessionData") {
      sendResponse({sessionData: sessionData});
    } else if (message.action === "resetSession") {
      resetSession();
      sendResponse({status: "reset"});
    } else if (message.action === "postSessionTweet") {
      postSessionTweet(message.tweet);
      sendResponse({status: "posting"});
    } else if (message.action === "setBotStatus") {
      if (message.status) {
        startBot();
      } else {
        stopBot();
      }
      sendResponse({status: "updated"});
    } else if (message.action === "collectTweets") {
      if (botActive) {
        processTweetsInView();
      }
      sendResponse({status: "ok"});
    } else if (message.action === "updateConfig") {
      loadConfig(function() {
        sendResponse({status: "updated"});
      });
      return true;
    }
    return true;
  });
}

// Start real-time tweet processing
function startRealTimeTweetProcessing() {
  // Initial delay to let page load
  setTimeout(() => {
    if (!botActive) return;

    console.log("Starting tweet collection...");
    collectTweetsToQueue();

    if (tweetQueue.length > 0) {
      console.log(`Found ${tweetQueue.length} initial tweets`);
      processNextInQueue();
    } else {
      console.log("No initial tweets found, starting scroll...");
      scheduleNextScrollSeries();
    }
  }, 3000);
}

// Collect tweets from DOM into queue (without processing immediately)
function collectTweetsToQueue() {
  if (!botActive) return;

  // Safely select tweet elements
  let tweetElements = [];
  try {
    tweetElements = Array.from(document.querySelectorAll(tweetSelectors.tweetSelector) || []);
  } catch (error) {
    console.error("Error selecting tweets:", error);
    return;
  }

  let addedCount = 0;

  for (const tweetEl of tweetElements) {
    try {
      const validElement = getDOMElement(tweetEl);
      if (!validElement) continue;

      const tweetData = extractTweetData(validElement);

      // Skip if already processed or in queue
      if (!tweetData || processedTweets.has(tweetData.id)) continue;

      // Skip if already in queue
      if (tweetQueue.some(t => t.id === tweetData.id)) continue;

      // Skip if text too short or too long
      if (tweetData.text.length < 10 || tweetData.text.length > 280) {
        processedTweets.add(tweetData.id); // Mark as processed to skip
        continue;
      }

      // Skip non-English tweets
      if (!isLikelyEnglish(tweetData.text)) {
        processedTweets.add(tweetData.id); // Mark as processed to skip
        continue;
      }

      // Skip replies if replyToReplies is disabled
      if (tweetData.isReply && config.replyToReplies !== true) {
        console.log(`Skipping reply tweet: ${tweetData.id}`);
        processedTweets.add(tweetData.id); // Mark as processed to skip
        continue;
      }

      // Add to queue
      tweetQueue.push(tweetData);
      addedCount++;
      console.log(`Added tweet to queue: ${tweetData.id} (queue size: ${tweetQueue.length})`);

    } catch (error) {
      console.error("Error collecting tweet:", error);
    }
  }

  if (addedCount > 0) {
    console.log(`Collected ${addedCount} new tweets. Total queue: ${tweetQueue.length}`);
  }
}

// Process next tweet in queue (one at a time)
async function processNextInQueue() {
  if (!botActive || isProcessingQueue || tweetQueue.length === 0) {
    if (tweetQueue.length === 0) {
      console.log("Queue empty - ready for more scrolling");
      scheduleNextScrollSeries();
    }
    return;
  }

  // Check daily limit
  const today = new Date().toISOString().split('T')[0];
  const todayResponses = sessionData.respondedTweets.filter(t =>
    t.responseTimestamp && t.responseTimestamp.startsWith(today)
  ).length;

  if (todayResponses >= config.maxRepliesPerDay) {
    console.log(`Daily response limit (${config.maxRepliesPerDay}) reached. Stopping bot...`);
    stopBot();
    return;
  }

  // Check session limit
  if (sessionData.sessionRepliesCount >= config.maxRepliesPerSession) {
    console.log(`Session response limit (${config.maxRepliesPerSession}) reached. Refreshing page...`);
    resetSessionAndRefreshPage();
    return;
  }

  isProcessingQueue = true;

  // Get next tweet from queue
  const tweetData = tweetQueue.shift();
  console.log(`Processing tweet from queue: ${tweetData.id} (${tweetQueue.length} remaining)`);

  try {
    // Mark as processed
    processedTweets.add(tweetData.id);
    lastResponseTime = Date.now();

    // Save to collected tweets
    sessionData.collectedTweets.push(tweetData);
    if (sessionData.collectedTweets.length > 50) {
      sessionData.collectedTweets = sessionData.collectedTweets.slice(-50);
    }

    // Like tweet based on settings
    if (config.likeOption === 'all') {
      await likeTweet(tweetData);
    }

    // Analyze tweet with AI
    console.log(`Analyzing tweet: "${tweetData.text.substring(0, 50)}..."`);
    await analyzeTweetSequential(tweetData);

    saveSessionData();

  } catch (error) {
    console.error("Error processing tweet from queue:", error);
  }

  isProcessingQueue = false;

  // Process next tweet after cooldown
  const cooldownMs = (config.apiCooldownSeconds || 5) * 1000;
  console.log(`Waiting ${cooldownMs/1000}s before next tweet...`);

  setTimeout(() => {
    if (botActive) {
      // Collect any new tweets that appeared
      collectTweetsToQueue();
      processNextInQueue();
    }
  }, cooldownMs);
}

// Analyze tweet sequentially (waits for completion)
async function analyzeTweetSequential(tweet) {
  if (!botActive) return;

  try {
    // Check verified filter
    if (config.onlyVerifiedForReplies === true && tweet.isVerified !== true) {
      console.log(`Skipping non-verified tweet: ${tweet.id} from @${tweet.author}`);
      sessionData.analyzedTweets.push({
        id: tweet.id,
        text: tweet.text,
        analysis: "skipped_not_verified",
        timestamp: new Date().toISOString()
      });
      return;
    }

    // Check if already replied
    if (repliedToTweets.has(tweet.id)) {
      console.log(`Already replied to tweet: ${tweet.id}`);
      return;
    }

    // Reply to everything mode - skip AI analysis
    if (config.replyMode === 'all') {
      console.log(`Reply mode: ALL - replying to tweet: ${tweet.id} without AI analysis`);

      sessionData.analyzedTweets.push({
        id: tweet.id,
        text: tweet.text,
        analysis: "reply_all_mode",
        timestamp: new Date().toISOString()
      });

      if (sessionData.analyzedTweets.length > 50) {
        sessionData.analyzedTweets = sessionData.analyzedTweets.slice(-50);
      }

      await generateAndPostReply(tweet);
      return;
    }

    // AI decision mode
    const analysisPromptWithFormat = `${config.analysisPrompt} if yes, respond with ONLY 'yes'. if no, respond with ONLY 'no'.`;

    console.log(`Sending tweet to AI for analysis...`);
    lastApiCallTime = Date.now();
    apiCallCounter++;

    const apiResponse = await callOpenAI({
      messages: [
        {
          role: "system",
          content: analysisPromptWithFormat
        },
        {
          role: "user",
          content: `Analyze this tweet and decide if it's worth replying to: "${tweet.text}" - by @${tweet.author}`
        }
      ]
    });

    if (!apiResponse || !apiResponse.choices || apiResponse.choices.length === 0) {
      console.log("No response from AI for analysis");
      return;
    }

    const analysis = apiResponse.choices[0].message.content.toLowerCase().trim();
    console.log(`AI analysis result: "${analysis}" for tweet: ${tweet.id}`);

    // Save analysis result
    sessionData.analyzedTweets.push({
      id: tweet.id,
      text: tweet.text,
      analysis: analysis,
      timestamp: new Date().toISOString()
    });

    if (sessionData.analyzedTweets.length > 50) {
      sessionData.analyzedTweets = sessionData.analyzedTweets.slice(-50);
    }

    // Check if AI said yes
    if (analysis.includes('yes')) {
      console.log(`AI approved reply for tweet: ${tweet.id}`);
      await generateAndPostReply(tweet);
    } else {
      console.log(`AI rejected reply for tweet: ${tweet.id}`);
    }

  } catch (error) {
    console.error("Error in sequential analysis:", error);
  }
}

// Legacy function for compatibility
function processTweetsInView() {
  if (!botActive) return;
  collectTweetsToQueue();
  if (tweetQueue.length > 0 && !isProcessingQueue) {
    processNextInQueue();
  }
}

// Reset session and refresh page
function resetSessionAndRefreshPage() {
  const today = new Date().toISOString().split('T')[0];

  // Clear queue
  tweetQueue = [];
  isProcessingQueue = false;

  // Keep today's responses but reset session counter
  sessionData.sessionRepliesCount = 0;
  sessionData.collectedTweets = [];
  sessionData.analyzedTweets = [];

  saveSessionData();

  console.log("Refreshing page to start new session...");
  window.location.reload();
}

// Like a tweet
async function likeTweet(tweet) {
  if (!botActive) return false;

  try {
    console.log(`Attempting to like tweet: ${tweet.id}`);

    if (!document.body.contains(tweet.element)) {
      console.log("Tweet element is no longer in DOM for liking");
      return false;
    }

    const likeButton = tweet.element.querySelector(tweetSelectors.likeButtonSelector);
    if (!likeButton) {
      console.log("Like button not found");
      return false;
    }

    likeButton.click();
    console.log(`Liked tweet: ${tweet.id}`);

    await new Promise(resolve => setTimeout(resolve, 500));

    return true;
  } catch (error) {
    console.error(`Error liking tweet: ${tweet.id}`, error);
    return false;
  }
}

// Find follow button in element
function findFollowButton(tweetElement) {
  try {
    console.log("Searching for follow button in tweet element");

    // Check buttons for follow state
    let isAlreadyFollowing = false;
    const allButtons = tweetElement.querySelectorAll('button[data-testid], div[data-testid]');

    for (const btn of allButtons) {
      const testId = btn.getAttribute('data-testid') || '';

      if (testId.includes('-unfollow')) {
        console.log("Found unfollow button, user is already being followed");
        isAlreadyFollowing = true;
        return {
          button: btn,
          isFollowing: true
        };
      }
      else if (testId.includes('-follow') && !testId.includes('-unfollow')) {
        console.log("Found follow button with data-testid:", testId);
        return {
          button: btn,
          isFollowing: false
        };
      }
    }

    // Method 1: Data attribute based search
    const followSelectors = [
      '[data-testid="userFollowIndicator"]',
      '[data-testid="followButton"]',
      '[data-testid="UserCell-content"] [role="button"]',
      '[data-testid="User-Name"] ~ [role="button"]'
    ];

    for (const selector of followSelectors) {
      const buttons = tweetElement.querySelectorAll(selector);
      if (buttons.length > 0) {
        for (const btn of buttons) {
          console.log(`Found potential follow button using selector: ${selector}`);

          const buttonText = btn.textContent.trim().toLowerCase();
          const isFollowing = buttonText === "following" || buttonText === "takip ediliyor" ||
                            buttonText.includes("following") || buttonText.includes("takip ediliyor");

          const innerButton = btn.querySelector('div[role="button"], button');
          if (innerButton) {
            console.log("Found inner button");
            return {
              button: innerButton,
              isFollowing: isFollowing
            };
          }

          return {
            button: btn,
            isFollowing: isFollowing
          };
        }
      }
    }

    // Method 2: Text-based search
    const followTexts = ["follow", "following", "takip et", "takip ediliyor"];

    const clickableElements = tweetElement.querySelectorAll('button, a[role="link"], [role="button"]');
    for (const element of clickableElements) {
      const elementText = element.textContent.trim().toLowerCase();
      for (const followText of followTexts) {
        if (elementText === followText || elementText.includes(followText)) {
          console.log(`Found follow button with text: ${elementText}`);
          const isFollowing = elementText === "following" || elementText === "takip ediliyor" ||
                            elementText.includes("following") || elementText.includes("takip ediliyor");
          return {
            button: element,
            isFollowing: isFollowing
          };
        }
      }
    }

    // Search in span elements
    const spans = tweetElement.querySelectorAll('span');
    for (const span of spans) {
      const spanText = span.textContent.trim().toLowerCase();
      for (const followText of followTexts) {
        if (spanText === followText || spanText.includes(followText)) {
          console.log(`Found span with follow text: ${spanText}`);
          const isFollowing = spanText === "following" || spanText === "takip ediliyor" ||
                            spanText.includes("following") || spanText.includes("takip ediliyor");

          // Find clickable parent
          let parent = span.parentElement;
          let depth = 0;
          while (parent && depth < 5 && parent.tagName !== 'BODY' &&
                (parent.getAttribute('role') !== 'button' && parent.tagName !== 'BUTTON' && parent.tagName !== 'A')) {
            parent = parent.parentElement;
            depth++;
          }

          if (parent && (parent.getAttribute('role') === 'button' || parent.tagName === 'BUTTON' || parent.tagName === 'A')) {
            console.log("Found clickable parent element for span");
            return {
              button: parent,
              isFollowing: isFollowing
            };
          }

          console.log("Returning span itself as no clickable parent found");
          return {
            button: span,
            isFollowing: isFollowing
          };
        }
      }
    }

    console.log("Could not find any follow button after exhaustive search");
    return {
      button: null,
      isFollowing: false
    };
  } catch (error) {
    console.error("Error finding follow button:", error);
    return {
      button: null,
      isFollowing: false
    };
  }
}

// Follow a user
async function followUser(username, userId, tweetElement) {
  if (!botActive || !config.autoFollowEnabled) return false;

  // Check if already followed
  if (followedUsers.has(userId)) {
    console.log(`User ${username} (${userId}) is already followed`);
    return false;
  }

  try {
    console.log(`Attempting to follow user: ${username} (${userId})`);

    // Check verified status
    const isVerified = Boolean(safeQuerySelector(tweetElement, '[data-testid="icon-verified"]'));
    console.log(`User ${username} isVerified: ${isVerified}`);

    if (config.onlyVerifiedForFollow === true && !isVerified) {
      console.log(`Skipping follow for non-verified user: ${username}`);
      return false;
    }

    // Try direct follow button in tweet
    const specificFollowSelector = `[data-testid="userFollowIndicator"], button[data-testid="follow"], [data-testid^="follow-${username}"], [data-testid$="-follow"], [data-testid$="-unfollow"]`;
    const directButtons = tweetElement.querySelectorAll(specificFollowSelector);

    for (const btn of directButtons) {
      const testId = btn.getAttribute('data-testid') || '';

      if (testId.includes('-unfollow')) {
        console.log(`User ${username} is already being followed (unfollow button found)`);

        followedUsers.add(userId);
        sessionData.followedUsers.push({
          id: userId,
          username: username,
          followTimestamp: new Date().toISOString(),
          note: "Already following"
        });
        saveSessionData();

        return true;
      }

      if (testId.includes('-follow') && !testId.includes('-unfollow')) {
        console.log("Found direct follow button in tweet, clicking it");

        try {
          btn.click();
          await new Promise(resolve => setTimeout(resolve, 3000));

          followedUsers.add(userId);
          sessionData.followedUsers.push({
            id: userId,
            username: username,
            followTimestamp: new Date().toISOString(),
            note: "Direct follow button click"
          });
          saveSessionData();

          console.log(`Directly followed user: ${username}`);
          return true;
        } catch (e) {
          console.error("Error clicking direct follow button:", e);
        }
      }
    }

    // Get user metrics via hover
    const userMetrics = await getUserMetrics(username, tweetElement);

    if (!userMetrics) {
      console.log(`Could not get user metrics for ${username}`);
      return false;
    }

    console.log(`User ${username} metrics:`, userMetrics);

    // Check follower count
    if (userMetrics.followers < config.minFollowers) {
      console.log(`User ${username} has ${userMetrics.followers} followers, less than minimum ${config.minFollowers}`);
      if (userMetrics.profileImage) {
        userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
      }
      return false;
    }

    // Check mutual followers
    if (userMetrics.mutualFollowers < config.minMutualFollowers) {
      console.log(`User ${username} has ${userMetrics.mutualFollowers} mutual followers, less than minimum ${config.minMutualFollowers}`);
      if (userMetrics.profileImage) {
        userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
      }
      return false;
    }

    // Find follow button
    const followResult = findFollowButton(tweetElement);
    const initialButton = followResult.button;
    const isAlreadyFollowing = followResult.isFollowing;

    if (isAlreadyFollowing) {
      console.log(`Already following ${username} (detected from button state)`);

      followedUsers.add(userId);
      sessionData.followedUsers.push({
        id: userId,
        username: username,
        followTimestamp: new Date().toISOString(),
        note: "Already following (button state)"
      });
      saveSessionData();

      if (userMetrics.profileImage) {
        userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
      }

      return true;
    }

    // Try tooltip follow button
    let tooltipFollowButton = null;

    if (userMetrics.tooltip) {
      console.log("Looking for follow button in tooltip");

      const allButtons = userMetrics.tooltip.querySelectorAll('button[data-testid], div[data-testid]');
      for (const btn of allButtons) {
        const testId = btn.getAttribute('data-testid') || '';

        if (testId.includes('-unfollow')) {
          console.log(`User ${username} is already being followed (tooltip)`);

          followedUsers.add(userId);
          sessionData.followedUsers.push({
            id: userId,
            username: username,
            followTimestamp: new Date().toISOString(),
            note: "Already following (tooltip)"
          });
          saveSessionData();

          if (userMetrics.profileImage) {
            userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
          }

          return true;
        }

        if (testId.includes('-follow') && !testId.includes('-unfollow')) {
          tooltipFollowButton = btn;
          console.log("Found follow button in tooltip:", testId);
          break;
        }
      }

      if (!tooltipFollowButton) {
        const buttons = Array.from(userMetrics.tooltip.querySelectorAll('div[role="button"], button, a'));
        for (const button of buttons) {
          const buttonText = button.textContent.trim().toLowerCase();
          if ((buttonText === "follow" || buttonText === "takip et") &&
              !(buttonText === "following" || buttonText === "takip ediliyor")) {
            tooltipFollowButton = button;
            console.log("Found follow button with text:", buttonText);
            break;
          }

          if (buttonText === "following" || buttonText === "takip ediliyor") {
            console.log(`User ${username} is already being followed (tooltip text)`);

            followedUsers.add(userId);
            sessionData.followedUsers.push({
              id: userId,
              username: username,
              followTimestamp: new Date().toISOString(),
              note: "Already following (tooltip text)"
            });
            saveSessionData();

            if (userMetrics.profileImage) {
              userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
            }

            return true;
          }
        }
      }
    }

    // Use initial button if no tooltip button found
    if (!tooltipFollowButton && initialButton) {
      console.log("Using follow button found during initial search");
      tooltipFollowButton = initialButton;
    }

    if (!tooltipFollowButton) {
      console.log(`Follow button not found for ${username}`);
      if (userMetrics.profileImage) {
        userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
      }
      return false;
    }

    // Check button text
    const buttonText = tooltipFollowButton.textContent.trim().toLowerCase();
    if (buttonText.includes("following") || buttonText.includes("takip ediliyor")) {
      console.log(`Already following ${username} (button text)`);

      followedUsers.add(userId);
      sessionData.followedUsers.push({
        id: userId,
        username: username,
        followTimestamp: new Date().toISOString(),
        note: "Already following (button text)"
      });
      saveSessionData();

      if (userMetrics.profileImage) {
        userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
      }

      return true;
    }

    // Click follow button
    console.log(`Clicking follow button for: ${username}`);
    try {
      tooltipFollowButton.click();
      console.log("Follow button clicked");
    } catch (e) {
      console.error("Error clicking follow button:", e);
    }

    await new Promise(resolve => setTimeout(resolve, 3000));

    // Add to followed users
    followedUsers.add(userId);
    sessionData.followedUsers.push({
      id: userId,
      username: username,
      followTimestamp: new Date().toISOString()
    });
    saveSessionData();

    // Remove hover
    if (userMetrics.profileImage) {
      userMetrics.profileImage.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true, cancelable: true, view: window}));
    }

    console.log(`Followed user: ${username}`);
    return true;
  } catch (error) {
    console.error(`Error following user ${username}:`, error);
    return false;
  }
}

// Get user metrics via hover
async function getUserMetrics(username, tweetElement) {
  try {
    console.log(`Getting metrics for user: ${username}`);

    // Find profile image
    let profileImage = null;

    // Try specific username selector
    const userAvatarSelector = `[data-testid^="UserAvatar-Container-${username}"], [data-testid^="UserAvatar-Container"]`;
    profileImage = tweetElement.querySelector(userAvatarSelector);

    // Try default selectors
    if (!profileImage) {
      const selectorArray = tweetSelectors.profileImageSelector.split(',');
      for (const selector of selectorArray) {
        const elements = tweetElement.querySelectorAll(selector.trim());
        if (elements.length > 0) {
          profileImage = elements[0];
          break;
        }
      }
    }

    // Try data-testid partial match
    if (!profileImage) {
      const allElements = tweetElement.querySelectorAll('*');
      for (const el of allElements) {
        const testidAttr = el.getAttribute('data-testid') || '';
        if (testidAttr.includes(username) || testidAttr.includes('UserAvatar') || testidAttr.includes('Avatar')) {
          profileImage = el;
          break;
        }
      }
    }

    // Try header image
    if (!profileImage) {
      const headerImg = tweetElement.querySelector('[data-testid="Tweet-User-Name"] ~ img, .r-1adg3ll img');
      if (headerImg) {
        profileImage = headerImg;
      } else {
        const allImages = tweetElement.querySelectorAll('img');
        if (allImages.length > 0) {
          profileImage = allImages[0];
        }
      }
    }

    // Try profile links
    if (!profileImage) {
      const profileLinks = tweetElement.querySelectorAll('a[role="link"]');
      if (profileLinks.length > 0) {
        profileImage = profileLinks[0];
      }
    }

    // Try author header
    if (!profileImage) {
      const authorHeader = tweetElement.querySelector('[data-testid="User-Name"]');
      if (authorHeader) {
        profileImage = authorHeader;
      }
    }

    if (!profileImage) {
      console.log("Profile image not found, using default metrics");
      return {
        followers: config.minFollowers + 1,
        mutualFollowers: config.minMutualFollowers + 1,
        profileImage: null,
        directFollow: true
      };
    }

    console.log(`Found profile image for ${username}, triggering hover`);

    // Trigger hover events
    profileImage.dispatchEvent(new MouseEvent('mouseenter', {bubbles: true, cancelable: true, view: window}));
    profileImage.dispatchEvent(new MouseEvent('mouseover', {bubbles: true, cancelable: true, view: window}));

    // Wait for tooltip
    console.log("Waiting for tooltip to load");
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Find tooltip and extract metrics
    const tooltips = Array.from(document.querySelectorAll('[role="tooltip"], [data-testid="HoverCard"], .css-1dbjc4n[style*="position: absolute"], [data-testid^="hover"], [style*="z-index: 1000"]')) || [];

    let followersCount = 0;
    let mutualFollowersCount = 0;
    let foundTooltip = false;

    for (const tooltip of tooltips) {
      const tooltipText = tooltip.textContent || "";

      if (tooltipText.includes(username) ||
          tooltipText.toLowerCase().includes("followers") ||
          tooltipText.toLowerCase().includes("takipçi") ||
          tooltipText.toLowerCase().includes("follow")) {
        foundTooltip = true;

        // Extract followers count
        const followersMatch = tooltipText.match(/(\d+(?:,\d+)*(?:\.\d+)?[KkMm]?)\s*followers/i) ||
                              tooltipText.match(/(\d+(?:,\d+)*(?:\.\d+)?[KkMm]?)\s*takipçi/i);

        if (followersMatch && followersMatch[1]) {
          const rawCount = followersMatch[1].toLowerCase();
          if (rawCount.includes('k')) {
            followersCount = parseInt(parseFloat(rawCount.replace(/k/i, '')) * 1000);
          } else if (rawCount.includes('m')) {
            followersCount = parseInt(parseFloat(rawCount.replace(/m/i, '')) * 1000000);
          } else {
            followersCount = parseInt(rawCount.replace(/,/g, ''));
          }
          console.log(`Extracted followers count: ${followersCount}`);
        }

        // Extract mutual followers count
        const mutualMatch = tooltipText.match(/(\d+(?:,\d+)*(?:\.\d+)?[KkMm]?)\s*mutual followers/i) ||
                           tooltipText.match(/(\d+(?:,\d+)*(?:\.\d+)?[KkMm]?)\s*ortak takipçi/i);

        if (mutualMatch && mutualMatch[1]) {
          const rawCount = mutualMatch[1].toLowerCase();
          if (rawCount.includes('k')) {
            mutualFollowersCount = parseInt(parseFloat(rawCount.replace(/k/i, '')) * 1000);
          } else if (rawCount.includes('m')) {
            mutualFollowersCount = parseInt(parseFloat(rawCount.replace(/m/i, '')) * 1000000);
          } else {
            mutualFollowersCount = parseInt(rawCount.replace(/,/g, ''));
          }
          console.log(`Extracted mutual followers count: ${mutualFollowersCount}`);
        }

        break;
      }
    }

    // Use defaults if not found
    if (followersCount === 0) {
      followersCount = config.minFollowers;
    }

    if (mutualFollowersCount === 0) {
      mutualFollowersCount = config.minMutualFollowers;
    }

    return {
      followers: followersCount,
      mutualFollowers: mutualFollowersCount,
      profileImage: profileImage,
      tooltip: foundTooltip ? tooltips.find(t => t.textContent.includes(username) ||
                                          t.textContent.toLowerCase().includes("followers") ||
                                          t.textContent.toLowerCase().includes("takipçi")) : null
    };
  } catch (error) {
    console.error("Error getting user metrics:", error);
    return {
      followers: config.minFollowers,
      mutualFollowers: config.minMutualFollowers,
      profileImage: null,
      directFollow: true
    };
  }
}

// Analyze a tweet
async function analyzeTweet(tweet) {
  if (!botActive) return;

  try {
    // Check daily limit
    const today = new Date().toISOString().split('T')[0];
    const todayResponses = sessionData.respondedTweets.filter(t =>
      t.responseTimestamp && t.responseTimestamp.startsWith(today)
    ).length;

    if (todayResponses >= config.maxRepliesPerDay) {
      console.log(`Daily response limit (${config.maxRepliesPerDay}) reached. Stopping bot...`);
      stopBot();
      return;
    }

    // Check session limit
    if (sessionData.sessionRepliesCount >= config.maxRepliesPerSession) {
      console.log(`Session response limit (${config.maxRepliesPerSession}) reached. Refreshing page...`);
      resetSessionAndRefreshPage();
      return;
    }

    // Check API call limit
    if (apiCallCounter >= 50) {
      console.log("Daily API call limit reached. Skipping analysis.");
      return;
    }

    // Check verified filter
    if (config.onlyVerifiedForReplies === true && tweet.isVerified !== true) {
      console.log(`Skipping non-verified tweet: ${tweet.id} from ${tweet.author}`);

      sessionData.analyzedTweets.push({
        ...tweet,
        aiDecision: "skipped_not_verified",
        analysisTimestamp: new Date().toISOString()
      });

      saveSessionData();
      return;
    }

    console.log(`Analyzing tweet: ${tweet.id}`);

    // Update activity timestamp
    lastResponseTime = Date.now();
    lastApiCallTime = Date.now();
    apiCallCounter++;

    // Build analysis prompt
    const analysisPromptWithResponse = `${config.analysisPrompt} if yes, respond with ONLY 'yes'. if no, respond with ONLY 'no'.`;

    // Call API for analysis
    const apiResponse = await callOpenAI({
      messages: [
        {
          role: "system",
          content: analysisPromptWithResponse
        },
        {
          role: "user",
          content: `Should I reply to this tweet from ${tweet.author}: "${tweet.text}"`
        }
      ]
    });

    // Parse response
    let shouldRespond = false;

    if (apiResponse && apiResponse.choices && apiResponse.choices.length > 0 && apiResponse.choices[0].message) {
      const content = apiResponse.choices[0].message.content.toLowerCase().trim();
      shouldRespond = content.includes('yes');

      sessionData.analyzedTweets.push({
        ...tweet,
        aiDecision: shouldRespond ? "respond" : "ignore",
        analysisTimestamp: new Date().toISOString()
      });

      console.log(`Analysis result for tweet ${tweet.id}: ${shouldRespond ? "YES" : "NO"}`);

      saveSessionData();

      if (!botActive) return;

      // If should respond and not already replied
      if (shouldRespond && !repliedToTweets.has(tweet.id)) {
        // Check limits again
        if (sessionData.sessionRepliesCount >= config.maxRepliesPerSession) {
          console.log(`Session limit reached before replying. Refreshing...`);
          resetSessionAndRefreshPage();
          return;
        }

        const currentTodayResponses = sessionData.respondedTweets.filter(t =>
          t.responseTimestamp && t.responseTimestamp.startsWith(today)
        ).length;

        if (currentTodayResponses >= config.maxRepliesPerDay) {
          console.log(`Daily limit reached before replying. Stopping...`);
          stopBot();
          return;
        }

        // Like replied tweets if configured
        if (config.likeOption === 'replied') {
          await likeTweet(tweet);
        }

        // Try to follow user
        let followAttempted = false;
        const isAlreadyFollowing = followedUsers.has(tweet.authorId);

        if (config.autoFollowEnabled && !isAlreadyFollowing) {
          if (config.onlyVerifiedForFollow === true && tweet.isVerified !== true) {
            console.log(`Skipping follow for non-verified user: ${tweet.author}`);
          } else {
            followAttempted = true;
            await followUser(tweet.author, tweet.authorId, tweet.element);
          }
        }

        // Generate response
        const response = await generateResponse(tweet);

        if (!botActive) return;

        // Send reply
        await respondToTweetElement(tweet, response);

        // Retry follow if not attempted
        if (config.autoFollowEnabled && !followAttempted && !isAlreadyFollowing) {
          if (!(config.onlyVerifiedForFollow === true && tweet.isVerified !== true)) {
            await followUser(tweet.author, tweet.authorId, tweet.element);
          }
        }
      }
    }
  } catch (error) {
    console.error(`Error analyzing tweet: ${tweet.id}`, error);
  }
}

// Check if element is in viewport
function isElementInViewport(el) {
  const rect = el.getBoundingClientRect();
  return (
    rect.top >= 0 &&
    rect.left >= 0 &&
    rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
    rect.right <= (window.innerWidth || document.documentElement.clientWidth)
  );
}

// Check if text is likely English
function isLikelyEnglish(text) {
  const englishWords = [
    "the", "and", "is", "in", "it", "to", "of", "for", "with", "on", "at", "by", "this", "that",
    "from", "not", "but", "what", "all", "were", "when", "your", "can", "said", "there", "use",
    "an", "each", "which", "she", "do", "how", "their", "will", "other", "about", "out", "many",
    "then", "them", "these", "so", "some", "would", "make", "like", "time", "just"
  ];

  const cleanText = text.toLowerCase().replace(/[^\w\s]/g, "");
  const words = cleanText.split(/\s+/);

  let englishWordCount = 0;
  words.forEach(word => {
    if (englishWords.includes(word)) {
      englishWordCount++;
    }
  });

  const englishRatio = englishWordCount / words.length;
  return englishRatio > 0.1;
}

// Extract tweet data from element
function extractTweetData(tweetElement) {
  try {
    const validElement = getDOMElement(tweetElement);
    if (!validElement) return null;

    // Skip promoted tweets
    if (safeQuerySelector(validElement, '[data-testid="tweet-promoted-indicator"]')) {
      return null;
    }

    // Skip retweets
    if (safeQuerySelector(validElement, '[data-testid="socialContext"]')) {
      return null;
    }

    // Get tweet ID
    const timeElement = safeQuerySelector(validElement, 'time');
    if (!timeElement || !timeElement.parentElement || !timeElement.parentElement.getAttribute('href')) {
      return null;
    }

    const tweetUrl = timeElement.parentElement.getAttribute('href');
    const tweetId = tweetUrl.split('/').pop();

    // Get author
    const authorElement = safeQuerySelector(validElement, '[data-testid="User-Name"]');
    const authorName = authorElement ? authorElement.textContent.trim() : "Unknown Author";

    // Check verified status
    const isVerified = Boolean(validElement.querySelector('[data-testid="icon-verified"]'));
    console.log(`Tweet from ${authorName} isVerified: ${isVerified}`);

    // Get author ID
    let authorId = "";
    const authorLinkElement = authorElement ? authorElement.querySelector('a') : null;
    if (authorLinkElement && authorLinkElement.getAttribute('href')) {
      const authorUrl = authorLinkElement.getAttribute('href');
      authorId = authorUrl.replace(/^\//, '');
    }

    // Get tweet text
    const textElement = safeQuerySelector(validElement, '[data-testid="tweetText"]');
    const tweetText = textElement ? textElement.textContent.trim() : "";

    if (!tweetText) {
      return null;
    }

    // Check if tweet is a reply (has "Replying to @username" indicator)
    // Look for the specific reply indicator element that Twitter uses
    const allSpans = validElement.querySelectorAll('span');
    let isReply = false;
    for (const span of allSpans) {
      const spanText = span.textContent?.toLowerCase() || "";
      if (spanText.startsWith("replying to")) {
        isReply = true;
        break;
      }
    }

    return {
      id: tweetId,
      url: `https://twitter.com${tweetUrl}`,
      author: authorName,
      authorId: authorId || authorName.replace(/\s+/g, ''),
      text: tweetText,
      element: validElement,
      timestamp: new Date().toISOString(),
      isVerified: isVerified,
      isReply: isReply
    };
  } catch (error) {
    console.error("Error extracting tweet data:", error);
    return null;
  }
}

// Generate and post reply for approved tweet
async function generateAndPostReply(tweet) {
  if (!botActive) return;

  try {
    console.log(`Generating reply for approved tweet: ${tweet.id}`);

    // Wait a bit before generating response
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Generate response
    const response = await generateResponse(tweet);

    if (!response || response.length === 0) {
      console.log("Empty response generated, skipping reply");
      return;
    }

    console.log(`Generated response: "${response}"`);

    // Like the tweet if setting is 'replied'
    if (config.likeOption === 'replied') {
      await likeTweet(tweet);
    }

    // Wait before posting
    await new Promise(resolve => setTimeout(resolve, 1500 + Math.random() * 1500));

    // Post the reply
    const success = await respondToTweetElement(tweet, response);

    if (success) {
      console.log(`Successfully replied to tweet: ${tweet.id}`);

      // Check if should follow
      if (config.autoFollowEnabled && !followedUsers.has(tweet.author)) {
        await checkAndFollowUser(tweet);
      }
    } else {
      console.log(`Failed to reply to tweet: ${tweet.id}`);
    }

  } catch (error) {
    console.error("Error in generateAndPostReply:", error);
  }
}

// Generate response for a tweet
async function generateResponse(tweet) {
  if (!botActive) return "";

  try {
    lastApiCallTime = Date.now();
    apiCallCounter++;

    // Build reply prompt
    const replyPromptWithFormat = `${config.replyPrompt} in lowercase, no hashtags, never use dots, under 140 characters, and NEVER mention following, follower, or anything related to following the user. Never say you're following them.`;

    const apiResponse = await callOpenAI({
      messages: [
        {
          role: "system",
          content: replyPromptWithFormat
        },
        {
          role: "user",
          content: `Generate a response to this tweet from ${tweet.author}: "${tweet.text}"`
        }
      ]
    });

    if (apiResponse && apiResponse.choices && apiResponse.choices.length > 0 && apiResponse.choices[0].message) {
      let content = apiResponse.choices[0].message.content.trim();

      // Remove trailing punctuation
      content = content.replace(/\.$/, '');
      content = content.replace(/[.,;:!?]$/, '');

      // Filter follow-related words
      content = content.replace(/\bfollow(ing|ed|er|ers)?\b/gi, "");
      content = content.replace(/\btakip (et|ediyorum|ettim)\b/gi, "");
      content = content.replace(/smash(ed|ing)? (that )?(follow|the follow) button/gi, "");

      return content;
    }

    return `interesting take on "${tweet.text.substring(0, 20)}..." need to dive deeper into this`;
  } catch (error) {
    console.error("Error generating response:", error);
    return "looks interesting tell me more about this";
  }
}

// Generate follow response (uses normal reply prompt)
async function generateFollowResponse(tweet) {
  if (!botActive) return "";

  try {
    lastApiCallTime = Date.now();
    apiCallCounter++;

    // Use the normal reply prompt for follow responses too
    const replyPromptWithFormat = `${config.replyPrompt} in lowercase, no hashtags, never use dots, under 140 characters.`;

    const apiResponse = await callOpenAI({
      messages: [
        {
          role: "system",
          content: replyPromptWithFormat
        },
        {
          role: "user",
          content: `Generate a casual reply to this tweet from ${tweet.author}: "${tweet.text}"`
        }
      ]
    });

    if (apiResponse && apiResponse.choices && apiResponse.choices.length > 0 && apiResponse.choices[0].message) {
      let content = apiResponse.choices[0].message.content.trim();

      content = content.replace(/\.$/, '');
      content = content.replace(/[.,;:!?]$/, '');

      return content;
    }

    return `ser this is based content`;
  } catch (error) {
    console.error("Error generating follow response:", error);
    return "fren this hits different lfg";
  }
}

// Call OpenAI API via background script
async function callOpenAI(payload) {
  try {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({
        action: 'callOpenAI',
        payload: payload
      }, response => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        if (response && response.error) {
          reject(new Error(response.error));
        } else {
          resolve(response);
        }
      });
    });
  } catch (error) {
    console.error('Error calling OpenAI API through background:', error);
    throw error;
  }
}

// Respond to a tweet element
async function respondToTweetElement(tweet, response) {
  if (!botActive) return false;

  try {
    console.log(`Responding to tweet element: ${tweet.id}`);

    if (!document.body.contains(tweet.element)) {
      console.log("Tweet element is no longer in DOM");
      return false;
    }

    // Scroll to tweet first (natural behavior)
    console.log("Scrolling to tweet...");
    tweet.element.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // Wait for scroll to complete
    await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 500));

    if (!botActive) return false;

    // Small pause like reading the tweet
    await new Promise(resolve => setTimeout(resolve, 500 + Math.random() * 1000));

    if (!botActive) return false;

    // Find reply button
    const replyButton = tweet.element.querySelector(tweetSelectors.replyButtonSelector);
    if (!replyButton) {
      console.log("Reply button not found");
      return false;
    }

    // Safety checks to avoid wrong buttons
    const buttonText = replyButton.textContent.trim().toLowerCase();
    if (buttonText.includes("explain") || buttonText.includes("grok")) {
      console.log(`Avoiding click on button with text: ${buttonText}`);
      return false;
    }

    const buttonRect = replyButton.getBoundingClientRect();
    const screenWidth = window.innerWidth;

    if (buttonRect.right > (screenWidth * 0.8) && buttonRect.top < 100) {
      console.log("Avoiding click on upper-right corner button");
      return false;
    }

    const testId = replyButton.getAttribute('data-testid') || '';
    if (testId !== 'reply') {
      console.log(`Button has unexpected data-testid: ${testId}`);
      return false;
    }

    const ariaLabel = replyButton.getAttribute('aria-label') || '';
    if (ariaLabel.includes('Grok') || ariaLabel.includes('actions')) {
      console.log(`Avoiding click on button with aria-label: ${ariaLabel}`);
      return false;
    }

    // Click reply button
    replyButton.click();
    console.log("Clicked reply button");

    await new Promise(resolve => setTimeout(resolve, 2000));

    if (!botActive) return false;

    // Find compose textarea
    const composeTextarea = document.querySelector(tweetSelectors.tweetComposeSelector);

    if (!composeTextarea) {
      console.error("Textarea not found");
      return false;
    }

    // Focus and click textarea
    console.log("Clicking textarea before writing");
    composeTextarea.click();
    composeTextarea.focus();

    await new Promise(resolve => setTimeout(resolve, 1000));

    if (!botActive) return false;

    // Insert text
    try {
      if (document.queryCommandSupported('insertText')) {
        composeTextarea.focus();
        document.execCommand('insertText', false, response);
        console.log("Used execCommand to insert text");
      } else {
        composeTextarea.textContent = response;
        console.log("Set textarea textContent");

        const inputEvent = new Event('input', { bubbles: true });
        composeTextarea.dispatchEvent(inputEvent);
      }
    } catch (error) {
      console.error("Error writing text:", error);
      return false;
    }

    await new Promise(resolve => setTimeout(resolve, 1500));

    if (!botActive) return false;

    // Find and click tweet button
    const tweetButton = document.querySelector(tweetSelectors.tweetSubmitSelector);
    if (!tweetButton) {
      console.error("Tweet button not found");
      return false;
    }

    console.log("Clicking tweet button");
    tweetButton.click();

    // Mark as replied
    repliedToTweets.add(tweet.id);

    // Increment session counter
    sessionData.sessionRepliesCount = (sessionData.sessionRepliesCount || 0) + 1;

    // Add to responded tweets
    sessionData.respondedTweets.push({
      ...tweet,
      response: response,
      responseTimestamp: new Date().toISOString()
    });

    saveSessionData();

    // Update last response time
    lastResponseTime = Date.now();
    console.log("Updated last response time:", new Date(lastResponseTime).toLocaleTimeString());

    console.log("Successfully sent tweet reply");
    console.log(`Session replies: ${sessionData.sessionRepliesCount}/${config.maxRepliesPerSession}`);

    // Check if session limit reached
    if (sessionData.sessionRepliesCount >= config.maxRepliesPerSession) {
      console.log(`Session limit reached after reply. Refreshing page...`);
      setTimeout(() => {
        resetSessionAndRefreshPage();
      }, 3000);
    }

    return true;
  } catch (error) {
    console.error(`Error responding to tweet element: ${tweet.id}`, error);
    return false;
  }
}

// Post a session tweet (works independently of bot status)
function postSessionTweet(tweetText) {
  // Post on current page without redirecting
  setTimeout(async () => {
    try {
      // Find compose button
      const composeButton = document.querySelector('[data-testid="SideNav_NewTweet_Button"]');
      if (!composeButton) {
        throw new Error("Compose tweet button not found");
      }

      composeButton.click();

      await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 1000));

      // Find textarea
      const tweetTextarea = document.querySelector(tweetSelectors.tweetComposeSelector);
      if (!tweetTextarea) {
        throw new Error("Tweet textarea not found");
      }

      tweetTextarea.click();
      tweetTextarea.focus();

      await new Promise(resolve => setTimeout(resolve, 800 + Math.random() * 1200));

      // Insert text
      if (document.queryCommandSupported('insertText')) {
        tweetTextarea.focus();
        document.execCommand('insertText', false, tweetText);
      } else {
        tweetTextarea.textContent = tweetText;
        const inputEvent = new Event('input', { bubbles: true });
        tweetTextarea.dispatchEvent(inputEvent);
      }

      await new Promise(resolve => setTimeout(resolve, 1500 + Math.random() * 2500));

      // Click tweet button
      const tweetButton = document.querySelector(tweetSelectors.tweetSubmitSelector);
      if (!tweetButton) {
        throw new Error("Tweet button not found");
      }

      tweetButton.click();

      // Save session tweet
      sessionData.sessionTweet = tweetText;
      saveSessionData();

      console.log("Posted session tweet:", tweetText);
    } catch (error) {
      console.error("Error posting session tweet:", error);
    }
  }, 500 + Math.random() * 500);
}

// Reset session
function resetSession() {
  const today = new Date().toISOString().split('T')[0];

  // Clear queue
  tweetQueue = [];
  isProcessingQueue = false;

  // Keep today's responses for daily count
  const todayResponses = sessionData.respondedTweets
    ? sessionData.respondedTweets.filter(t => t.responseTimestamp && t.responseTimestamp.startsWith(today))
    : [];

  sessionData = {
    collectedTweets: [],
    analyzedTweets: [],
    respondedTweets: todayResponses,
    sessionTweet: "",
    sessionRepliesCount: 0,
    followedUsers: sessionData.followedUsers || []
  };

  processedTweets = new Set();
  repliedToTweets = new Set(todayResponses.map(t => t.id));

  saveSessionData();

  console.log("Session reset");
}

// Save session data to storage
function saveSessionData() {
  chrome.storage.local.set({
    twitterAiSession: sessionData
  });
}
