// popup.js - Chaddy Bot Extension Popup Controller

document.addEventListener('DOMContentLoaded', function() {
  // DOM Elements - Dashboard
  const collectedCountEl = document.getElementById('collected-count');
  const analyzedCountEl = document.getElementById('analyzed-count');
  const respondedCountEl = document.getElementById('responded-count');
  const sessionRepliesCountEl = document.getElementById('session-replies-count');
  const sessionRepliesLimitEl = document.getElementById('session-replies-limit');
  const dailyRepliesCountEl = document.getElementById('daily-replies-count');
  const dailyRepliesLimitEl = document.getElementById('daily-replies-limit');
  const sessionProgressEl = document.getElementById('session-progress');
  const dailyProgressEl = document.getElementById('daily-progress');
  const followCountEl = document.getElementById('follow-count');
  const generateTweetButton = document.getElementById('generate-tweet');
  const tweetPreviewEl = document.getElementById('tweet-preview');
  const postTweetButton = document.getElementById('post-tweet');
  const resetSessionButton = document.getElementById('reset-session');
  const statusEl = document.getElementById('status');
  const toggleBotButton = document.getElementById('toggle-bot');
  const statusIndicator = document.getElementById('status-indicator');
  const statusText = document.getElementById('status-text');

  // DOM Elements - Settings
  const saveSettingsButton = document.getElementById('save-settings');
  const resetSettingsButton = document.getElementById('reset-settings');

  // AI Provider elements
  const aiProviderSelect = document.getElementById('aiProvider');
  const aiModelSelect = document.getElementById('aiModel');
  const apiKeyInput = document.getElementById('apiKey');
  const toggleApiKeyButton = document.getElementById('toggleApiKey');
  const apiKeyNote = document.getElementById('apiKeyNote');

  // Model options for each provider
  const modelOptions = {
    openai: [
      { value: 'gpt-4o-mini', label: 'GPT-4o Mini (Fast & Cheap)' },
      { value: 'gpt-4o', label: 'GPT-4o (Best Quality)' },
      { value: 'gpt-4-turbo', label: 'GPT-4 Turbo' },
      { value: 'gpt-3.5-turbo', label: 'GPT-3.5 Turbo (Cheapest)' }
    ],
    anthropic: [
      { value: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet (Best)' },
      { value: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku (Fast & Cheap)' },
      { value: 'claude-3-opus-20240229', label: 'Claude 3 Opus (Most Powerful)' }
    ],
    google: [
      { value: 'gemini-2.0-flash-exp', label: 'Gemini 2.0 Flash (Fast & Cheap)' },
      { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash (Fastest)' },
      { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro (Best Quality)' }
    ]
  };

  // API key dashboard links
  const apiKeyLinks = {
    openai: { url: 'https://platform.openai.com/api-keys', name: 'OpenAI Dashboard' },
    anthropic: { url: 'https://console.anthropic.com/settings/keys', name: 'Anthropic Console' },
    google: { url: 'https://aistudio.google.com/app/apikey', name: 'Google AI Studio' }
  };

  // Settings input fields
  const maxRepliesPerSessionInput = document.getElementById('maxRepliesPerSession');
  const maxRepliesPerSessionValueDisplay = document.getElementById('maxRepliesPerSession-value');
  const maxRepliesPerDayInput = document.getElementById('maxRepliesPerDay');
  const maxRepliesPerDayValueDisplay = document.getElementById('maxRepliesPerDay-value');
  const apiCooldownSecondsInput = document.getElementById('apiCooldownSeconds');
  const autoFollowEnabledInput = document.getElementById('autoFollowEnabled');
  const minFollowersInput = document.getElementById('minFollowers');
  const minMutualFollowersInput = document.getElementById('minMutualFollowers');
  const analysisPromptInput = document.getElementById('analysisPrompt');
  const replyPromptInput = document.getElementById('replyPrompt');
  const sessionTweetPromptInput = document.getElementById('sessionTweetPrompt');
  const likeOptions = document.querySelectorAll('input[name="likeOption"]');

  // Note: followReplyPrompt removed - using normal replyPrompt for follow replies

  // Reply mode settings
  const replyModeOptions = document.querySelectorAll('input[name="replyMode"]');

  // Reply to replies setting
  const replyToRepliesInput = document.getElementById('replyToReplies');

  // Verified account filter settings
  const onlyVerifiedForRepliesInput = document.getElementById('onlyVerifiedForReplies');
  const onlyVerifiedForFollowInput = document.getElementById('onlyVerifiedForFollow');

  // Tab navigation
  const tabButtons = document.querySelectorAll('.tab');
  const tabContents = document.querySelectorAll('.content');

  // Default configuration values
  const defaultConfig = {
    aiProvider: 'openai',
    aiModel: 'gpt-4o-mini',
    apiKey: '',
    apiCooldownSeconds: 5,
    maxRepliesPerSession: 20,
    maxRepliesPerDay: 50,
    likeOption: 'all',
    replyToReplies: false,
    replyMode: 'ai',
    autoFollowEnabled: true,
    minFollowers: 100,
    minMutualFollowers: 5,
    onlyVerifiedForReplies: false,
    onlyVerifiedForFollow: false,
    analysisPrompt: "you are a solana degen whos been in crypto since 2021. decide if this tweet deserves a reply. say YES to: alpha, market takes, project discussions, genuine questions, good memes. say NO to: giveaways, engagement bait, obvious shills, generic motivational posts, asking for follows/likes. be picky - only reply if a real trader would actually engage.",
    replyPrompt: "you are a crypto twitter user who trades memecoins. write a genuine reply to this tweet. be natural and conversational - sometimes agree, sometimes ask questions, sometimes joke, sometimes share your opinion. vary your style - not every reply needs slang. just be real. NEVER use emojis. NEVER act surprised or shocked. no periods at end, lowercase, under 140 chars.",
    sessionTweetPrompt: "you are a solana degen. write an original tweet about one of these: a hot take on crypto/market, something funny about degen life, an observation about ct (crypto twitter), memecoin culture. rules: all lowercase, no periods, no hashtags, under 200 chars. NEVER use emojis. NEVER act surprised or shocked. sound authentic not like a bot. use slang naturally when it fits."
  };

  // Initialize popup
  loadSessionData();
  loadBotStatus();
  loadSettings();

  // Event listeners - Dashboard
  generateTweetButton.addEventListener('click', generateSessionTweet);
  postTweetButton.addEventListener('click', postSessionTweet);
  resetSessionButton.addEventListener('click', resetSession);
  toggleBotButton.addEventListener('click', toggleBot);
  saveSettingsButton.addEventListener('click', saveSettings);
  resetSettingsButton.addEventListener('click', resetToDefaultSettings);

  // Event listeners - Sliders
  maxRepliesPerSessionInput.addEventListener('input', function() {
    maxRepliesPerSessionValueDisplay.textContent = this.value;
  });

  maxRepliesPerDayInput.addEventListener('input', function() {
    maxRepliesPerDayValueDisplay.textContent = this.value;
  });

  // Event listener - AI Provider change
  aiProviderSelect.addEventListener('change', function() {
    updateModelOptions(this.value);
    updateApiKeyLink(this.value);
  });

  // Event listener - Toggle API key visibility
  toggleApiKeyButton.addEventListener('click', function() {
    if (apiKeyInput.type === 'password') {
      apiKeyInput.type = 'text';
    } else {
      apiKeyInput.type = 'password';
    }
  });

  // Update model dropdown based on selected provider
  function updateModelOptions(provider) {
    const models = modelOptions[provider] || modelOptions.openai;
    aiModelSelect.innerHTML = '';

    models.forEach(model => {
      const option = document.createElement('option');
      option.value = model.value;
      option.textContent = model.label;
      aiModelSelect.appendChild(option);
    });
  }

  // Update API key link based on provider
  function updateApiKeyLink(provider) {
    const linkInfo = apiKeyLinks[provider] || apiKeyLinks.openai;
    apiKeyNote.innerHTML = `Get your API key from <a href="${linkInfo.url}" target="_blank">${linkInfo.name}</a>`;
  }

  // Tab navigation event listeners
  tabButtons.forEach(button => {
    button.addEventListener('click', function() {
      const tabName = this.getAttribute('data-tab');

      // Update tab buttons
      tabButtons.forEach(btn => btn.classList.remove('active'));
      this.classList.add('active');

      // Update tab contents
      tabContents.forEach(content => {
        content.classList.remove('active');
        if (content.id === `${tabName}-tab`) {
          content.classList.add('active');
        }
      });
    });
  });

  // Load session data from content script or storage
  function loadSessionData() {
    chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
      if (tabs[0] && (tabs[0].url.includes('twitter.com') || tabs[0].url.includes('x.com'))) {
        // On Twitter/X - get data from content script
        chrome.tabs.sendMessage(tabs[0].id, {action: "getSessionData"}, function(response) {
          if (chrome.runtime.lastError) {
            console.log("Error contacting content script:", chrome.runtime.lastError);
            loadStoredSessionData();
            return;
          }

          if (response && response.sessionData) {
            updateStats(response.sessionData);
          } else {
            loadStoredSessionData();
          }
        });
      } else {
        // Not on Twitter/X - load from storage
        loadStoredSessionData();
      }
    });
  }

  // Load bot status from storage
  function loadBotStatus() {
    chrome.storage.local.get(['botActive'], function(result) {
      const isActive = result.botActive === true;
      updateBotStatusUI(isActive);
    });
  }

  // Load settings from storage
  function loadSettings() {
    chrome.storage.sync.get(['botConfig'], function(result) {
      if (!result.botConfig) {
        // Try local storage if sync is empty
        chrome.storage.local.get(['botConfig'], function(localResult) {
          if (!localResult.botConfig) {
            // Save default config if nothing exists
            chrome.storage.sync.set({botConfig: defaultConfig}, function() {
              chrome.storage.local.set({botConfig: defaultConfig}, function() {
                console.log("Default config saved");
              });
            });
            result.botConfig = defaultConfig;
          } else {
            result.botConfig = localResult.botConfig;
            chrome.storage.sync.set({botConfig: result.botConfig});
          }
          applySettings(result.botConfig);
        });
      } else {
        // Sync local storage with sync storage
        chrome.storage.local.set({botConfig: result.botConfig});
        applySettings(result.botConfig);
      }
    });
  }

  // Apply settings to UI elements
  function applySettings(config) {
    // AI Provider settings
    const provider = config.aiProvider || 'openai';
    aiProviderSelect.value = provider;
    updateModelOptions(provider);
    updateApiKeyLink(provider);

    // Set model after options are populated
    setTimeout(() => {
      aiModelSelect.value = config.aiModel || defaultConfig.aiModel;
    }, 0);

    apiKeyInput.value = config.apiKey || '';

    apiCooldownSecondsInput.value = config.apiCooldownSeconds || 5;

    // Session replies limit
    maxRepliesPerSessionInput.value = config.maxRepliesPerSession || 20;
    maxRepliesPerSessionValueDisplay.textContent = config.maxRepliesPerSession || 20;
    sessionRepliesLimitEl.textContent = config.maxRepliesPerSession || 20;

    // Daily replies limit
    maxRepliesPerDayInput.value = config.maxRepliesPerDay || 50;
    maxRepliesPerDayValueDisplay.textContent = config.maxRepliesPerDay || 50;
    dailyRepliesLimitEl.textContent = config.maxRepliesPerDay || 50;

    // Follow settings
    autoFollowEnabledInput.checked = config.autoFollowEnabled !== false;
    minFollowersInput.value = config.minFollowers || 100;
    minMutualFollowersInput.value = config.minMutualFollowers || 5;

    // Reply mode setting
    const replyMode = config.replyMode || 'ai';
    const replyModeRadio = document.getElementById(`replyMode${replyMode.charAt(0).toUpperCase() + replyMode.slice(1)}`);
    if (replyModeRadio) replyModeRadio.checked = true;

    // Reply to replies setting
    replyToRepliesInput.checked = config.replyToReplies === true;

    // Verified filter settings
    onlyVerifiedForRepliesInput.checked = config.onlyVerifiedForReplies === true;
    onlyVerifiedForFollowInput.checked = config.onlyVerifiedForFollow === true;

    // Like option radio buttons
    const likeOption = config.likeOption || 'all';
    const likeRadio = document.getElementById(`like${likeOption.charAt(0).toUpperCase() + likeOption.slice(1)}`);
    if (likeRadio) likeRadio.checked = true;

    // Prompt values
    analysisPromptInput.value = config.analysisPrompt || defaultConfig.analysisPrompt;
    replyPromptInput.value = config.replyPrompt || defaultConfig.replyPrompt;
    sessionTweetPromptInput.value = config.sessionTweetPrompt || defaultConfig.sessionTweetPrompt;
  }

  // Save settings to storage
  function saveSettings() {
    // Validate API key
    const apiKey = apiKeyInput.value.trim();
    if (!apiKey) {
      showStatus('Please enter an API key');
      return;
    }

    // Get selected like option
    let selectedLikeOption = 'all';
    for (const option of likeOptions) {
      if (option.checked) {
        selectedLikeOption = option.value;
        break;
      }
    }

    // Get selected reply mode
    let selectedReplyMode = 'ai';
    for (const option of replyModeOptions) {
      if (option.checked) {
        selectedReplyMode = option.value;
        break;
      }
    }

    // Build config object
    const config = {
      aiProvider: aiProviderSelect.value,
      aiModel: aiModelSelect.value,
      apiKey: apiKey,
      apiCooldownSeconds: parseInt(apiCooldownSecondsInput.value) || 5,
      maxRepliesPerSession: parseInt(maxRepliesPerSessionInput.value) || 20,
      maxRepliesPerDay: parseInt(maxRepliesPerDayInput.value) || 50,
      likeOption: selectedLikeOption,
      replyMode: selectedReplyMode,
      replyToReplies: replyToRepliesInput.checked,
      autoFollowEnabled: autoFollowEnabledInput.checked,
      minFollowers: parseInt(minFollowersInput.value) || 100,
      minMutualFollowers: parseInt(minMutualFollowersInput.value) || 5,
      onlyVerifiedForReplies: onlyVerifiedForRepliesInput.checked,
      onlyVerifiedForFollow: onlyVerifiedForFollowInput.checked,
      analysisPrompt: analysisPromptInput.value.trim() || defaultConfig.analysisPrompt,
      replyPrompt: replyPromptInput.value.trim() || defaultConfig.replyPrompt,
      sessionTweetPrompt: sessionTweetPromptInput.value.trim() || defaultConfig.sessionTweetPrompt
    };

    // Update UI limits
    sessionRepliesLimitEl.textContent = config.maxRepliesPerSession;
    dailyRepliesLimitEl.textContent = config.maxRepliesPerDay;

    // Save to both sync and local storage
    chrome.storage.sync.set({botConfig: config}, function() {
      console.log("Settings saved to sync storage");

      chrome.storage.local.set({botConfig: config}, function() {
        showStatus('Settings saved!');

        // Notify content script about updated settings
        chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
          if (tabs[0] && (tabs[0].url.includes('twitter.com') || tabs[0].url.includes('x.com'))) {
            chrome.tabs.sendMessage(tabs[0].id, {
              action: "updateConfig",
              config: config
            }, function(response) {
              if (chrome.runtime.lastError) {
                console.log("Error contacting content script:", chrome.runtime.lastError);
                return;
              }

              if (response && response.status === "updated") {
                console.log("Content script config updated");
              }
            });
          }
        });
      });
    });
  }

  // Reset settings to defaults
  function resetToDefaultSettings() {
    if (confirm('Are you sure you want to reset all settings to default values? (API key will be kept)')) {
      // Keep the current API key
      const currentApiKey = apiKeyInput.value;

      // Reset AI provider settings
      aiProviderSelect.value = defaultConfig.aiProvider;
      updateModelOptions(defaultConfig.aiProvider);
      updateApiKeyLink(defaultConfig.aiProvider);
      aiModelSelect.value = defaultConfig.aiModel;
      apiKeyInput.value = currentApiKey; // Keep API key

      // Reset UI values
      apiCooldownSecondsInput.value = defaultConfig.apiCooldownSeconds;

      maxRepliesPerSessionInput.value = defaultConfig.maxRepliesPerSession;
      maxRepliesPerSessionValueDisplay.textContent = defaultConfig.maxRepliesPerSession;
      sessionRepliesLimitEl.textContent = defaultConfig.maxRepliesPerSession;

      maxRepliesPerDayInput.value = defaultConfig.maxRepliesPerDay;
      maxRepliesPerDayValueDisplay.textContent = defaultConfig.maxRepliesPerDay;
      dailyRepliesLimitEl.textContent = defaultConfig.maxRepliesPerDay;

      // Reset reply mode
      const defaultReplyModeRadio = document.getElementById(`replyMode${defaultConfig.replyMode.charAt(0).toUpperCase() + defaultConfig.replyMode.slice(1)}`);
      if (defaultReplyModeRadio) defaultReplyModeRadio.checked = true;

      replyToRepliesInput.checked = defaultConfig.replyToReplies;

      autoFollowEnabledInput.checked = defaultConfig.autoFollowEnabled;
      minFollowersInput.value = defaultConfig.minFollowers;
      minMutualFollowersInput.value = defaultConfig.minMutualFollowers;

      onlyVerifiedForRepliesInput.checked = defaultConfig.onlyVerifiedForReplies;
      onlyVerifiedForFollowInput.checked = defaultConfig.onlyVerifiedForFollow;

      const likeRadio = document.getElementById(`like${defaultConfig.likeOption.charAt(0).toUpperCase() + defaultConfig.likeOption.slice(1)}`);
      if (likeRadio) likeRadio.checked = true;

      analysisPromptInput.value = defaultConfig.analysisPrompt;
      replyPromptInput.value = defaultConfig.replyPrompt;
      sessionTweetPromptInput.value = defaultConfig.sessionTweetPrompt;

      // Save defaults to storage (keep API key)
      const resetConfig = { ...defaultConfig, apiKey: currentApiKey };
      chrome.storage.sync.set({botConfig: resetConfig}, function() {
        chrome.storage.local.set({botConfig: resetConfig}, function() {
          showStatus('Settings reset to defaults!');

          // Notify content script
          chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
            if (tabs[0] && (tabs[0].url.includes('twitter.com') || tabs[0].url.includes('x.com'))) {
              chrome.tabs.sendMessage(tabs[0].id, {
                action: "updateConfig",
                config: resetConfig
              });
            }
          });
        });
      });
    }
  }

  // Update bot status UI
  function updateBotStatusUI(isActive) {
    if (isActive) {
      toggleBotButton.classList.add('active');
      statusIndicator.classList.add('active');
      statusText.textContent = 'Online';
    } else {
      toggleBotButton.classList.remove('active');
      statusIndicator.classList.remove('active');
      statusText.textContent = 'Offline';
    }
  }

  // Toggle bot on/off
  function toggleBot() {
    chrome.storage.local.get(['botActive'], function(result) {
      const newStatus = !(result.botActive === true);

      chrome.storage.local.set({botActive: newStatus}, function() {
        updateBotStatusUI(newStatus);

        // Notify content script about status change
        chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
          if (tabs[0] && (tabs[0].url.includes('twitter.com') || tabs[0].url.includes('x.com'))) {
            chrome.tabs.sendMessage(tabs[0].id, {
              action: "setBotStatus",
              status: newStatus
            }, function(response) {
              if (chrome.runtime.lastError) {
                showStatus(`Bot ${newStatus ? 'started' : 'stopped'}!`);
                return;
              }

              if (response && response.status === "updated") {
                showStatus(`Bot ${newStatus ? 'started' : 'stopped'}!`);
              } else {
                showStatus(`Bot ${newStatus ? 'started' : 'stopped'}!`);
              }
            });
          } else {
            showStatus(`Bot ${newStatus ? 'started' : 'stopped'}!`);
          }
        });
      });
    });
  }

  // Load session data from local storage
  function loadStoredSessionData() {
    chrome.storage.local.get(['twitterAiSession'], function(result) {
      if (result.twitterAiSession) {
        updateStats(result.twitterAiSession);
      }
    });
  }

  // Update stats display
  function updateStats(sessionData) {
    collectedCountEl.textContent = sessionData.collectedTweets ? sessionData.collectedTweets.length : 0;
    analyzedCountEl.textContent = sessionData.analyzedTweets ? sessionData.analyzedTweets.length : 0;
    respondedCountEl.textContent = sessionData.respondedTweets ? sessionData.respondedTweets.length : 0;

    const today = new Date().toISOString().split('T')[0];

    // Session reply count
    const sessionCount = sessionData.sessionRepliesCount || 0;
    sessionRepliesCountEl.textContent = sessionCount;

    // Daily replies count
    const todayResponses = sessionData.respondedTweets ?
      sessionData.respondedTweets.filter(t => t.responseTimestamp && t.responseTimestamp.startsWith(today)).length : 0;
    dailyRepliesCountEl.textContent = todayResponses;

    // Update progress bars
    const sessionLimit = parseInt(sessionRepliesLimitEl.textContent) || 20;
    const dailyLimit = parseInt(dailyRepliesLimitEl.textContent) || 50;

    const sessionProgress = Math.min((sessionCount / sessionLimit) * 100, 100);
    const dailyProgress = Math.min((todayResponses / dailyLimit) * 100, 100);

    sessionProgressEl.style.width = `${sessionProgress}%`;
    dailyProgressEl.style.width = `${dailyProgress}%`;

    // Follow count
    followCountEl.textContent = sessionData.followedUsers ? sessionData.followedUsers.length : 0;

    // Show session tweet if exists
    if (sessionData.sessionTweet) {
      tweetPreviewEl.textContent = sessionData.sessionTweet;
      tweetPreviewEl.style.display = 'block';
      postTweetButton.style.display = 'block';
    } else {
      tweetPreviewEl.style.display = 'none';
      postTweetButton.style.display = 'none';
    }
  }

  // Generate and post a session tweet in one action
  function generateSessionTweet() {
    showStatus('Generating tweet...');

    chrome.runtime.sendMessage({action: 'generateSessionTweet'}, function(response) {
      if (chrome.runtime.lastError) {
        showStatus('Error: Could not contact background script');
        return;
      }

      if (response && response.tweet) {
        tweetPreviewEl.textContent = response.tweet;
        tweetPreviewEl.style.display = 'block';
        showStatus('Tweet generated! Posting...');

        // Automatically post the tweet
        postGeneratedTweet(response.tweet);
      } else if (response && response.error) {
        showStatus(`Error: ${response.error}`);
      } else {
        showStatus('Error generating tweet');
      }
    });
  }

  // Post the generated tweet automatically
  function postGeneratedTweet(tweetText) {
    chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
      if (tabs[0] && (tabs[0].url.includes('twitter.com') || tabs[0].url.includes('x.com'))) {
        chrome.tabs.sendMessage(tabs[0].id, {
          action: "postSessionTweet",
          tweet: tweetText
        }, function(response) {
          if (chrome.runtime.lastError) {
            showStatus('Error: Could not contact content script. Refresh Twitter page.');
            return;
          }

          if (response && response.status === "posting") {
            showStatus('Tweet is being posted!');
          } else {
            showStatus('Error sending tweet to Twitter');
          }
        });
      } else {
        showStatus('Please navigate to Twitter to post a tweet');
      }
    });
  }

  // Manual post for the preview (if needed)
  function postSessionTweet() {
    showStatus('Posting tweet...');
    postGeneratedTweet(tweetPreviewEl.textContent);
  }

  // Reset the current session
  function resetSession() {
    if (confirm('Are you sure you want to reset the session? This will clear all collected data.')) {
      showStatus('Resetting session...');

      chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
        if (tabs[0] && (tabs[0].url.includes('twitter.com') || tabs[0].url.includes('x.com'))) {
          chrome.tabs.sendMessage(tabs[0].id, {
            action: "resetSession"
          }, function(response) {
            if (chrome.runtime.lastError) {
              resetLocalStorageSession();
              return;
            }

            if (response && response.status === "reset") {
              showStatus('Session reset!');
              updateStats({
                collectedTweets: [],
                analyzedTweets: [],
                respondedTweets: [],
                sessionTweet: "",
                sessionRepliesCount: 0,
                followedUsers: []
              });
            } else {
              showStatus('Error resetting session');
            }
          });
        } else {
          resetLocalStorageSession();
        }
      });
    }
  }

  // Reset session in local storage
  function resetLocalStorageSession() {
    const today = new Date().toISOString().split('T')[0];

    chrome.storage.local.get(['twitterAiSession'], function(result) {
      const oldSession = result.twitterAiSession || {};

      // Keep today's responses to maintain daily count
      const todayResponses = oldSession.respondedTweets ?
        oldSession.respondedTweets.filter(t => t.responseTimestamp && t.responseTimestamp.startsWith(today)) : [];

      const newSession = {
        collectedTweets: [],
        analyzedTweets: [],
        respondedTweets: todayResponses,
        sessionTweet: "",
        sessionRepliesCount: 0,
        followedUsers: oldSession.followedUsers || []
      };

      chrome.storage.local.set({twitterAiSession: newSession}, function() {
        showStatus('Session reset!');
        updateStats(newSession);
      });
    });
  }

  // Show status message
  function showStatus(message) {
    statusEl.textContent = message;
    statusEl.classList.add('show');

    setTimeout(() => {
      statusEl.classList.remove('show');
    }, 3000);
  }
});
