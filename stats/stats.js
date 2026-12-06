document.addEventListener('DOMContentLoaded', function() {
    // Elements
    const totalBlogsElement = document.getElementById('total-blogs');
    const uniqueAuthorsElement = document.getElementById('unique-authors');
    const uniqueWebsitesElement = document.getElementById('unique-websites');
    const fiveStarCountElement = document.getElementById('five-star-count');
    const averageRatingElement = document.getElementById('average-rating');
    const activityGraphContainer = document.getElementById('activity-graph-container');
    const entriesListElement = document.getElementById('entries-list');
    const searchInput = document.getElementById('search-input');
    const sortSelect = document.getElementById('sort-select');
    
    // Store all blog entries globally
    let allBlogEntries = [];
    let selectedYear = null; // null means "last year"

    // Heatmap vs. trends, plus the trends view's own choices. Remembered per browser.
    const trendsContainer = document.getElementById('trends-container');
    let activityView = readPref('statsActivityView', 'heatmap');
    let trendsPeriod = readPref('statsTrendsPeriod', 'week');
    let trendsMetric = readPref('statsTrendsMetric', 'reads');
    const TREND_PERIODS = 12;
    const TREND_METRICS = [
      { key: 'reads', label: 'Reads', noun: 'reads' },
      { key: 'days', label: 'Days read', noun: 'days read' },
      { key: 'authors', label: 'Unique authors', noun: 'unique authors' },
    ];
    // How far back the chart goes: a number of periods, or every one since the first read.
    const TREND_RANGES = {
      week: [['12', '12 wks'], ['26', '26 wks'], ['52', '52 wks'], ['all', 'All']],
      month: [['12', '12 mo'], ['24', '24 mo'], ['all', 'All']],
    };
    const TREND_MIN_COLUMN = 10; // px per bar before the chart scrolls sideways
    const trendsRange = {
      week: readPref('statsTrendsRangeWeek', '12'),
      month: readPref('statsTrendsRangeMonth', '12'),
    };

    document.querySelectorAll('.activity-header .view-toggle-btn').forEach(btn => {
      btn.addEventListener('click', function() {
        activityView = btn.dataset.view;
        writePref('statsActivityView', activityView);
        applyActivityView();
      });
    });
    applyActivityView();

    // Load blog entries
    loadBlogEntries();
    
    // Add event listeners for filtering and sorting
    searchInput.addEventListener('input', updateEntriesList);
    sortSelect.addEventListener('change', updateEntriesList);
    
    function loadBlogEntries() {
      chrome.runtime.sendMessage({action: 'getBlogEntries'}, function(response) {
        if (chrome.runtime.lastError) {
          console.error('Error loading blog entries:', chrome.runtime.lastError);
          entriesListElement.innerHTML = '<p>Error loading entries. Please try again.</p>';
          return;
        }
        allBlogEntries = (response && response.blogEntries) || [];
        
        if (allBlogEntries.length === 0) {
          entriesListElement.innerHTML = '<p>No blog entries yet. Start tracking your reading!</p>';
          return;
        }
        
        // Create year filter buttons
        createYearFilters();
        
        // Update stats summary (default: last year)
        updateStatsSummary(allBlogEntries, selectedYear);
        
        // Create activity graph (default: last year)
        createActivityGraph(allBlogEntries, selectedYear);
        renderTrends();

        // Initialize entries list
        updateEntriesList();
      });
    }

    // A pull from another device writes straight to the cache; re-render so what you
    // captured on your phone appears here without a manual refresh.
    chrome.storage.onChanged.addListener(function(changes, area) {
      if (area === 'local' && (changes.entriesV3 || changes.readsV3)) {
        loadBlogEntries();
      }
    });
    
    function createYearFilters() {
      // Get all unique years from blog entries
      const years = new Set();
      const today = new Date();
      const currentYear = today.getFullYear();
      
      allBlogEntries.forEach(entry => {
        if (entry.date) {
          const entryDate = new Date(entry.date);
          const year = entryDate.getFullYear();
          if (year <= currentYear) {
            years.add(year);
          }
        }
      });
      
      // Add current year if not present
      years.add(currentYear);
      
      // Sort years in descending order
      const sortedYears = Array.from(years).sort((a, b) => b - a);
      
      // Create year filter container
      const activityGraphSection = document.querySelector('.activity-graph');
      let yearFilterContainer = document.getElementById('year-filter-container');
      
      if (!yearFilterContainer) {
        yearFilterContainer = document.createElement('div');
        yearFilterContainer.id = 'year-filter-container';
        yearFilterContainer.className = 'year-filter-container';
        
        // Insert after the heading row
        const header = activityGraphSection.querySelector('.activity-header');
        header.insertAdjacentElement('afterend', yearFilterContainer);
        yearFilterContainer.style.display = activityView === 'trends' ? 'none' : '';
      }
      
      yearFilterContainer.innerHTML = '';
      
      // Add "Last year" button
      const lastYearBtn = document.createElement('button');
      lastYearBtn.className = 'year-filter-btn active';
      lastYearBtn.textContent = 'Last year';
      lastYearBtn.dataset.year = '';
      lastYearBtn.addEventListener('click', function() {
        selectedYear = null;
        updateYearFilterButtons();
        updateStatsSummary(allBlogEntries, selectedYear);
        createActivityGraph(allBlogEntries, selectedYear);
      });
      yearFilterContainer.appendChild(lastYearBtn);
      
      // Add year buttons
      sortedYears.forEach(year => {
        const yearBtn = document.createElement('button');
        yearBtn.className = 'year-filter-btn';
        yearBtn.textContent = year.toString();
        yearBtn.dataset.year = year;
        yearBtn.addEventListener('click', function() {
          selectedYear = year;
          updateYearFilterButtons();
          updateStatsSummary(allBlogEntries, selectedYear);
          createActivityGraph(allBlogEntries, selectedYear);
        });
        yearFilterContainer.appendChild(yearBtn);
      });
      
      // Add "Total" button
      const totalBtn = document.createElement('button');
      totalBtn.className = 'year-filter-btn';
      totalBtn.textContent = 'Total';
      totalBtn.dataset.year = 'total';
      totalBtn.addEventListener('click', function() {
        selectedYear = 'total';
        updateYearFilterButtons();
        updateStatsSummary(allBlogEntries, selectedYear);
        createActivityGraph(allBlogEntries, selectedYear);
      });
      yearFilterContainer.appendChild(totalBtn);
    }
    
    function updateYearFilterButtons() {
      const buttons = document.querySelectorAll('#year-filter-container .year-filter-btn');
      buttons.forEach(btn => {
        const btnYear = btn.dataset.year === '' ? null : (btn.dataset.year === 'total' ? 'total' : parseInt(btn.dataset.year));
        if (btnYear === selectedYear) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
    }
    
    function updateStatsSummary(blogEntries, yearFilter) {
      // Filter entries by year if specified
      let filteredEntries = blogEntries;
      const today = new Date();
      
      if (yearFilter === 'total') {
        // Show all entries (no filtering)
        filteredEntries = blogEntries;
      } else if (yearFilter !== null) {
        filteredEntries = blogEntries.filter(entry => {
          if (!entry.date) return false;
          const entryDate = new Date(entry.date);
          const entryYear = entryDate.getFullYear();
          if (entryYear !== yearFilter) return false;
          // If it's the current year, only include entries up to today
          if (yearFilter === today.getFullYear()) {
            return entryDate <= today;
          }
          return true;
        });
      } else {
        // Filter to last 365 days
        const oneYearAgo = new Date();
        oneYearAgo.setDate(today.getDate() - 365);
        filteredEntries = blogEntries.filter(entry => {
          if (!entry.date) return false;
          const entryDate = new Date(entry.date);
          return entryDate >= oneYearAgo && entryDate <= today;
        });
      }
      
      const totalBlogs = filteredEntries.length;
      
      // Get unique authors
      const uniqueAuthors = new Set();
      filteredEntries.forEach(entry => {
        if (entry.author && entry.author.trim() !== '') {
          uniqueAuthors.add(entry.author.trim().toLowerCase());
        }
      });
      
      // Get unique websites
      const uniqueWebsites = new Set();
      filteredEntries.forEach(entry => {
        if (entry.website && entry.website.trim() !== '') {
          uniqueWebsites.add(entry.website.trim().toLowerCase());
        }
      });
      
      // Calculate average rating
      const validRatings = filteredEntries.filter(entry => entry.rating > 0);
      const avgRating = validRatings.length > 0 
        ? validRatings.reduce((sum, entry) => sum + entry.rating, 0) / validRatings.length 
        : 0;
      
      // Count 5-star articles
      const fiveStarArticles = filteredEntries.filter(entry => entry.rating === 5);

      // "Total" counts reading sessions, so a re-read shows up twice -- same as the
      // heatmap. Distinct articles are shown underneath when the two differ.
      const uniqueArticles = new Set(filteredEntries.map(entry => entry.urlKey || entry.url)).size;
      const uniqueArticlesElement = document.getElementById('unique-articles');
      if (uniqueArticlesElement) {
        uniqueArticlesElement.textContent =
          uniqueArticles === totalBlogs ? '' : `${uniqueArticles} unique`;
      }

      // Update DOM
      totalBlogsElement.textContent = totalBlogs;
      document.getElementById('unique-authors').textContent = uniqueAuthors.size;
      document.getElementById('unique-websites').textContent = uniqueWebsites.size;
      fiveStarCountElement.textContent = fiveStarArticles.length;
      averageRatingElement.textContent = avgRating.toFixed(1);
    }
    
    function createActivityGraph(blogEntries, yearFilter) {
      try {
        let startDate, endDate, titleText;
        const today = new Date();
        
        if (yearFilter === 'total') {
          // For "total", just show the last year view (same as "last year" filter)
          endDate = new Date(today);
          startDate = new Date(today);
          startDate.setDate(endDate.getDate() - 365);
          const totalReads = blogEntries.length;
          titleText = `${totalReads} read${totalReads === 1 ? '' : 's'} total`;
        } else if (yearFilter !== null) {
          // Filter to specific year - show full year (365/366 days)
          startDate = new Date(yearFilter, 0, 1); // January 1st of the year
          endDate = new Date(yearFilter, 11, 31, 23, 59, 59); // December 31st of the year
          const readsInYear = blogEntries.filter(entry => {
            if (!entry.date) return false;
            const entryDate = new Date(entry.date);
            return entryDate >= startDate && entryDate <= endDate;
          }).length;
          titleText = `${readsInYear} read${readsInYear === 1 ? '' : 's'} in ${yearFilter}`;
        } else {
          // Filter to last 365 days
          endDate = new Date(today);
          startDate = new Date(today);
          startDate.setDate(endDate.getDate() - 365);
          const readsLastYear = blogEntries.filter(entry => {
            if (!entry.date) return false;
            const entryDate = new Date(entry.date);
            return entryDate >= startDate && entryDate <= endDate;
          }).length;
          titleText = `${readsLastYear} read${readsLastYear === 1 ? '' : 's'} in the last year`;
        }
        
        // Update the activity graph heading
        const activityHeader = document.querySelector('#activity-graph-container').previousElementSibling;
        if (activityHeader && activityHeader.tagName === 'H2') {
          activityHeader.textContent = titleText;
        }
        
        // Create a map for counting blog entries by date
        const entriesByDate = new Map();
        // Create a map for storing blog entries by date
        const blogsByDate = new Map();
        
        // Initialize with empty counts and empty arrays for ALL days in the range
        for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
          const dateStr = formatDate(d);
          entriesByDate.set(dateStr, 0);
          blogsByDate.set(dateStr, []);
        }
        
        // Count entries by date and collect blogs
        if (Array.isArray(blogEntries)) {
          blogEntries.forEach(entry => {
            try {
              if (entry && entry.date) {
                const entryDate = new Date(entry.date);
                // Check if entry is within the date range (use startDate and endDate, not today)
                if (entryDate >= startDate && entryDate <= endDate) {
                  const dateStr = formatDate(entryDate);
                  
                  // Update count
                  entriesByDate.set(dateStr, (entriesByDate.get(dateStr) || 0) + 1);
                  
                  // Add to blogs array - make sure array exists
                  if (!blogsByDate.has(dateStr)) {
                    blogsByDate.set(dateStr, []);
                  }
                  
                  const blogsArray = blogsByDate.get(dateStr);
                  if (Array.isArray(blogsArray)) {
                    blogsArray.push(entry);
                  }
                }
              }
            } catch (err) {
              console.error('Error processing entry:', err);
            }
          });
        }
        
        // Find max count for scaling
        const maxCount = Math.max(...entriesByDate.values(), 1);
        
        // Create Github-style activity graph
        activityGraphContainer.innerHTML = '';
        
        // Align startDate to the previous Sunday (start of the week)
        const graphStartDate = new Date(startDate);
        const startDayOfWeek = graphStartDate.getDay();
        graphStartDate.setDate(graphStartDate.getDate() - startDayOfWeek);
        
        // Align endDate to the next Saturday (end of the week)
        const graphEndDate = new Date(endDate);
        const endDayOfWeek = graphEndDate.getDay();
        if (endDayOfWeek !== 6) {
          graphEndDate.setDate(graphEndDate.getDate() + (6 - endDayOfWeek));
        }
        
        // Calculate total weeks
        const totalDays = Math.ceil((graphEndDate - graphStartDate) / (1000 * 60 * 60 * 24)) + 1;
        const totalWeeks = Math.ceil(totalDays / 7);
        
        // --- Add month labels row ---
        const monthLabelsDiv = document.createElement('div');
        monthLabelsDiv.className = 'month-labels';
        
        // Track month labels by week
        let currentWeekDate = new Date(graphStartDate);
        let lastMonthLabel = -1;
        
        for (let week = 0; week < totalWeeks; week++) {
          const weekStartDate = new Date(graphStartDate);
          weekStartDate.setDate(weekStartDate.getDate() + (week * 7));
          
          const monthLabel = document.createElement('div');
          monthLabel.className = 'month-label';
          
          // Check if this week contains the 1st of a month, or is the first week
          let showMonth = false;
          for (let day = 0; day < 7; day++) {
            const checkDate = new Date(weekStartDate);
            checkDate.setDate(checkDate.getDate() + day);
            if (checkDate.getDate() <= 7 && checkDate.getMonth() !== lastMonthLabel) {
              monthLabel.textContent = checkDate.toLocaleString('default', { month: 'short' });
              lastMonthLabel = checkDate.getMonth();
              showMonth = true;
              break;
            }
          }
          
          monthLabelsDiv.appendChild(monthLabel);
        }
        activityGraphContainer.appendChild(monthLabelsDiv);
        // --- End month labels row ---
        
        // Create the graph wrapper with day labels and grid
        const graphWrapper = document.createElement('div');
        graphWrapper.className = 'graph-wrapper';
        
        // Create days of week labels
        const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const dayLabelsDiv = document.createElement('div');
        dayLabelsDiv.className = 'day-labels';
        
        daysOfWeek.forEach((day, idx) => {
          const dayLabel = document.createElement('div');
          dayLabel.className = 'day-label';
          // Only show every other label to save space (like GitHub)
          dayLabel.textContent = (idx % 2 === 1) ? day : '';
          dayLabelsDiv.appendChild(dayLabel);
        });
        
        graphWrapper.appendChild(dayLabelsDiv);
        
        // Create the grid container
        const graphDiv = document.createElement('div');
        graphDiv.className = 'activity-grid';
        graphDiv.style.gridTemplateColumns = `repeat(${totalWeeks}, 1fr)`;
        
        // Add day cells - iterate by week (column) then by day (row)
        for (let week = 0; week < totalWeeks; week++) {
          for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
            const cellDate = new Date(graphStartDate);
            cellDate.setDate(cellDate.getDate() + (week * 7) + dayOfWeek);
            
            const dateStr = formatDate(cellDate);
            const count = entriesByDate.get(dateStr) || 0;
            const blogs = blogsByDate.get(dateStr) || [];
            
            const dayCell = document.createElement('div');
            dayCell.className = 'day-cell';
            dayCell.dataset.date = dateStr;
            
            // Hide cells outside the actual date range
            if (cellDate < startDate || cellDate > endDate) {
              dayCell.classList.add('day-cell-hidden');
            } else {
              // Add level class based on count
              if (count > 0) {
                const level = Math.min(Math.ceil(count * 4 / maxCount), 4);
                dayCell.classList.add(`day-cell-level-${level}`);
              }
              
              // Custom tooltip logic
              dayCell.addEventListener('mouseenter', function(e) {
                let tooltip = document.createElement('div');
                tooltip.className = 'custom-tooltip';
                tooltip.style.left = (e.clientX + 10) + 'px';
                tooltip.style.top = (e.clientY + 10) + 'px';
                // Add blog count next to date
                tooltip.innerHTML = `<div class='tooltip-date'>${dateStr} <span style="color:#888;font-size:13px;">(${blogs.length} blog${blogs.length === 1 ? '' : 's'})</span></div>`;
                if (blogs.length > 0) {
                  tooltip.innerHTML += `<ul class='tooltip-list'>` + blogs.map((entry, idx) => {
                    let title = entry.title || 'Untitled';
                    let author = entry.author ? ` <span class='tooltip-author'>&mdash; ${entry.author}</span>` : '';
                    let rating = entry.rating ? `<span class='tooltip-rating'>${'★'.repeat(entry.rating)}${'☆'.repeat(5 - entry.rating)}</span>` : '';
                    let url = entry.url || '#';
                    return `<li><a href='${url}' class='tooltip-link' target='_blank' rel='noopener'>${title}</a>${author} ${rating}</li>`;
                  }).join('') + `</ul>`;
                } else {
                  tooltip.innerHTML += `<div class='tooltip-empty'>No blogs</div>`;
                }
                document.body.appendChild(tooltip);
                dayCell._tooltip = tooltip;
                
                // Tooltip hover logic
                let hideTimeout;
                const removeTooltip = () => {
                  if (tooltip.parentNode) tooltip.parentNode.removeChild(tooltip);
                  dayCell._tooltip = null;
                };
                dayCell._hideTooltip = () => {
                  hideTimeout = setTimeout(removeTooltip, 100);
                };
                dayCell._clearHideTooltip = () => {
                  if (hideTimeout) clearTimeout(hideTimeout);
                };
                dayCell.addEventListener('mouseleave', dayCell._hideTooltip);
                tooltip.addEventListener('mouseenter', dayCell._clearHideTooltip);
                tooltip.addEventListener('mouseleave', dayCell._hideTooltip);
              });
              dayCell.addEventListener('mousemove', function(e) {
                if (dayCell._tooltip) {
                  dayCell._tooltip.style.left = (e.clientX + 10) + 'px';
                  dayCell._tooltip.style.top = (e.clientY + 10) + 'px';
                }
              });
            }
            
            graphDiv.appendChild(dayCell);
          }
        }
        
        graphWrapper.appendChild(graphDiv);
        activityGraphContainer.appendChild(graphWrapper);
      } catch (err) {
        console.error('Error creating activity graph:', err);
        activityGraphContainer.innerHTML = '<p>Error loading activity graph</p>';
      }
    }
    
    function updateEntriesList() {
      chrome.runtime.sendMessage({action: 'getBlogEntries'}, function(response) {
        if (chrome.runtime.lastError) {
          console.error('Error updating entries list:', chrome.runtime.lastError);
          return;
        }
        let blogEntries = (response && response.blogEntries) || [];
        
        // Apply search filter
        const searchTerm = searchInput.value.toLowerCase().trim();
        if (searchTerm) {
          blogEntries = blogEntries.filter(entry => 
            (entry.title && entry.title.toLowerCase().includes(searchTerm)) ||
            (entry.author && entry.author.toLowerCase().includes(searchTerm)) ||
            (entry.website && entry.website.toLowerCase().includes(searchTerm)) ||
            (entry.note && entry.note.toLowerCase().includes(searchTerm))
          );
        }
        
        // Apply sorting
        const sortOption = sortSelect.value;
        
        switch (sortOption) {
          case 'date-desc':
            blogEntries.sort((a, b) => new Date(b.date) - new Date(a.date));
            break;
          case 'date-asc':
            blogEntries.sort((a, b) => new Date(a.date) - new Date(b.date));
            break;
          case 'rating-desc':
            blogEntries.sort((a, b) => b.rating - a.rating);
            break;
          case 'rating-asc':
            blogEntries.sort((a, b) => a.rating - b.rating);
            break;
        }
        
        // Render entries list
        renderEntriesList(blogEntries);
      });
    }
    
    function renderEntriesList(blogEntries) {
      entriesListElement.innerHTML = '';
      
      if (blogEntries.length === 0) {
        entriesListElement.innerHTML = '<p>No matching entries found.</p>';
        return;
      }
      
      blogEntries.forEach(entry => {
        const entryCard = document.createElement('div');
        entryCard.className = 'entry-card';
        
        const entryHeader = document.createElement('div');
        entryHeader.className = 'entry-header';
        
        // Title with link
        const titleElement = document.createElement('a');
        titleElement.className = 'entry-title';
        titleElement.href = entry.url;
        titleElement.target = '_blank';
        titleElement.textContent = entry.title || 'Untitled';
        entryHeader.appendChild(titleElement);
        
        // Rating stars
        const ratingElement = document.createElement('div');
        ratingElement.className = 'entry-rating';
        ratingElement.textContent = '★'.repeat(entry.rating) + '☆'.repeat(5 - entry.rating);
        entryHeader.appendChild(ratingElement);
        
        entryCard.appendChild(entryHeader);
        
        // Author and website info
        const infoElement = document.createElement('div');
        infoElement.className = 'entry-info';
        
        let infoText = '';
        if (entry.author) {
          infoText += `by ${entry.author}`;
        }
        
        if (entry.website) {
          infoText += infoText ? ` on ${entry.website}` : `on ${entry.website}`;
        }
        
        infoElement.textContent = infoText;
        entryCard.appendChild(infoElement);

        if (entry.note) {
          const noteElement = document.createElement('div');
          noteElement.className = 'entry-note';
          noteElement.textContent = entry.note;
          entryCard.appendChild(noteElement);
        }
        
        // Date, with an edit affordance alongside it
        const footer = document.createElement('div');
        footer.className = 'entry-footer';

        const dateElement = document.createElement('div');
        dateElement.className = 'entry-date';
        dateElement.textContent = formatDisplayDate(new Date(entry.date));
        footer.appendChild(dateElement);

        // Captures from the phone have no author -- the share sheet has no sensible
        // way to ask -- so they get filled in here.
        const editBtn = document.createElement('button');
        editBtn.className = 'entry-edit';
        editBtn.textContent = entry.author ? 'Edit' : '+ author';
        editBtn.title = 'Edit this entry';
        editBtn.onclick = () => openEditModal(entry);
        footer.appendChild(editBtn);

        entryCard.appendChild(footer);

        entriesListElement.appendChild(entryCard);
      });
    }

    function openEditModal(entry) {
      const modal = document.getElementById('edit-modal');
      const esc = (s) => String(s == null ? '' : s)
        .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

      modal.innerHTML = `
        <div class="modal-content edit-modal-content">
          <button class="modal-close" aria-label="Close">&times;</button>
          <h2>Edit entry</h2>
          <p class="edit-url">${esc(entry.url)}</p>
          <label>Title<input type="text" id="edit-title" value="${esc(entry.title)}"></label>
          <label>Author<input type="text" id="edit-author" value="${esc(entry.author)}"
            placeholder="e.g. Paul Graham" autocomplete="off"></label>
          <label>Website<input type="text" id="edit-website" value="${esc(entry.website)}"></label>
          <label>Rating</label>
          <div class="edit-stars" id="edit-stars">
            ${[1, 2, 3, 4, 5].map((v) =>
              `<span class="star${v <= entry.rating ? ' active' : ''}" data-value="${v}">★</span>`
            ).join('')}
            <button type="button" class="edit-clear-rating" id="edit-clear-rating">clear</button>
          </div>
          <label>Note <span class="edit-optional">(optional)</span><textarea id="edit-note" rows="3" maxlength="500"
            placeholder="A thought or two about it...">${esc(entry.note)}</textarea></label>
          <p class="edit-note">Edits apply to this article everywhere${
            entry.readId ? '; the rating applies to this reading on ' +
              formatDisplayDate(new Date(entry.date)) : ''
          }.</p>
          <div class="edit-actions">
            <button id="edit-cancel">Cancel</button>
            <button id="edit-save" class="primary">Save</button>
          </div>
          <p class="edit-error" id="edit-error"></p>
        </div>
      `;

      let rating = entry.rating || 0;
      const paint = () => {
        modal.querySelectorAll('#edit-stars .star').forEach((s) => {
          s.classList.toggle('active', parseInt(s.dataset.value, 10) <= rating);
        });
      };
      modal.querySelectorAll('#edit-stars .star').forEach((s) => {
        s.onclick = () => { rating = parseInt(s.dataset.value, 10); paint(); };
      });
      modal.querySelector('#edit-clear-rating').onclick = () => { rating = 0; paint(); };

      const close = () => { modal.style.display = 'none'; };
      modal.querySelector('.modal-close').onclick = close;
      modal.querySelector('#edit-cancel').onclick = close;
      modal.onclick = (e) => { if (e.target === modal) close(); };

      modal.querySelector('#edit-save').onclick = function() {
        const btn = this;
        btn.disabled = true;
        btn.textContent = 'Saving...';

        const message = {
          action: 'updateEntry',
          urlKey: entry.urlKey,
          url: entry.url,
          title: document.getElementById('edit-title').value.trim(),
          author: document.getElementById('edit-author').value.trim(),
          website: document.getElementById('edit-website').value.trim(),
          note: document.getElementById('edit-note').value.trim()
        };
        // Only send a rating when we know which reading it belongs to; an article
        // read twice has two independent ratings.
        if (entry.readId) {
          message.readId = entry.readId;
          message.rating = rating;
        }

        chrome.runtime.sendMessage(message, function(response) {
          btn.disabled = false;
          btn.textContent = 'Save';

          const err = document.getElementById('edit-error');
          if (chrome.runtime.lastError) {
            err.textContent = chrome.runtime.lastError.message;
            return;
          }
          if (!response || !response.success) {
            err.textContent = (response && response.message) || 'Could not save that.';
            return;
          }
          close();
          loadBlogEntries();
        });
      };

      modal.style.display = 'flex';
      setTimeout(() => {
        const a = document.getElementById('edit-author');
        if (a && !a.value) a.focus();
      }, 50);
    }
    
    // ---------- Trends view: week over week / month over month ----------

    function applyActivityView() {
      const isTrends = activityView === 'trends';
      document.querySelectorAll('.activity-header .view-toggle-btn').forEach(btn => {
        const active = btn.dataset.view === activityView;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      activityGraphContainer.style.display = isTrends ? 'none' : '';
      trendsContainer.style.display = isTrends ? '' : 'none';
      // The year buttons only drive the heatmap; trends always look back from today.
      const yearFilterContainer = document.getElementById('year-filter-container');
      if (yearFilterContainer) yearFilterContainer.style.display = isTrends ? 'none' : '';
      renderTrends();
    }

    function renderTrends() {
      if (activityView !== 'trends') return;
      trendsContainer.innerHTML = '';

      const now = new Date();
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const unit = trendsPeriod;
      const allPeriods = buildPeriods(unit, periodStart(now, unit));
      const current = allPeriods[allPeriods.length - 1];
      const previous = allPeriods[allPeriods.length - 2];

      // The current period is only partly over, so the headline compares it with the
      // previous one cut off at the same point (Sun-Tue vs. last Sun-Tue), not its full total.
      const elapsedDays = Math.round((tomorrow - current.start) / 86400000);
      const previousCutoff = new Date(previous.start);
      previousCutoff.setDate(previousCutoff.getDate() + elapsedDays);
      const previousToDate = trendMetrics(previous.entries.filter(entry => new Date(entry.date) < previousCutoff));

      // Period switch on the left, how far back to chart on the right
      const controls = document.createElement('div');
      controls.className = 'trend-controls';
      const periodButtons = document.createElement('div');
      periodButtons.className = 'year-filter-container';
      [['week', 'Week over week'], ['month', 'Month over month']].forEach(([value, label]) => {
        const btn = document.createElement('button');
        btn.className = 'year-filter-btn' + (value === trendsPeriod ? ' active' : '');
        btn.textContent = label;
        btn.addEventListener('click', function() {
          trendsPeriod = value;
          writePref('statsTrendsPeriod', trendsPeriod);
          renderTrends();
        });
        periodButtons.appendChild(btn);
      });
      controls.appendChild(periodButtons);

      const range = selectedRange();
      const rangeToggle = document.createElement('div');
      rangeToggle.className = 'view-toggle';
      TREND_RANGES[unit].forEach(([value, label]) => {
        const btn = document.createElement('button');
        btn.className = 'view-toggle-btn' + (value === range ? ' active' : '');
        btn.textContent = label;
        btn.addEventListener('click', function() {
          trendsRange[unit] = value;
          writePref(unit === 'week' ? 'statsTrendsRangeWeek' : 'statsTrendsRangeMonth', value);
          renderTrends();
        });
        rangeToggle.appendChild(btn);
      });
      controls.appendChild(rangeToggle);
      trendsContainer.appendChild(controls);

      // This period vs. the last one; clicking a tile charts that metric.
      const totalDays = Math.round((current.end - current.start) / 86400000);
      const caption = document.createElement('div');
      caption.className = 'trend-caption';
      caption.textContent = `This ${unit} so far · ${formatShortDate(current.start)} – ${formatShortDate(now)} ` +
        `(day ${elapsedDays} of ${totalDays})`;
      trendsContainer.appendChild(caption);

      const tiles = document.createElement('div');
      tiles.className = 'trend-tiles';
      TREND_METRICS.forEach(metric => {
        const value = current.metrics[metric.key];
        const before = previousToDate[metric.key];
        const diff = value - before;
        let delta;
        if (diff > 0) delta = `<span class="trend-delta up">▲ ${diff}</span> vs. ${before} by now last ${unit}`;
        else if (diff < 0) delta = `<span class="trend-delta down">▼ ${-diff}</span> vs. ${before} by now last ${unit}`;
        else delta = `<span class="trend-delta">Even</span> with ${before} by now last ${unit}`;

        const tile = document.createElement('button');
        tile.className = 'trend-tile' + (metric.key === trendsMetric ? ' active' : '');
        tile.setAttribute('aria-pressed', String(metric.key === trendsMetric));
        tile.innerHTML = `
          <span class="trend-tile-label">${metric.label}</span>
          <span class="trend-tile-value">${value}</span>
          <span class="trend-tile-line">${delta}</span>
          <span class="trend-tile-line muted">Last ${unit}: ${previous.metrics[metric.key]} total</span>`;
        tile.addEventListener('click', function() {
          trendsMetric = metric.key;
          writePref('statsTrendsMetric', trendsMetric);
          renderTrends();
        });
        tiles.appendChild(tile);
      });
      tiles.appendChild(buildTopTile(allPeriods, unit));
      trendsContainer.appendChild(tiles);

      const shown = range === 'all' ? allPeriods : allPeriods.slice(-Number(range));
      trendsContainer.appendChild(buildTrendChart(allPeriods, shown, unit, range));

      // Long ranges scroll sideways; start at the present.
      const scroller = trendsContainer.querySelector('.trend-scroll');
      scroller.scrollLeft = scroller.scrollWidth;
      if (scroller.scrollWidth > scroller.clientWidth) {
        trendsContainer.querySelector('.trend-legend-hint').textContent =
          `Click a bar to see its reads · scroll left for earlier ${unit}s`;
      }
    }

    // Every week/month from the first read (or at least TREND_PERIODS back) through the
    // current one, oldest first, each holding its reads. The last one is in progress.
    function buildPeriods(unit, currentStart) {
      const buckets = new Map();
      let earliest = shiftPeriod(currentStart, unit, -(TREND_PERIODS - 1));
      allBlogEntries.forEach(entry => {
        if (!entry.date) return;
        const entryDate = new Date(entry.date);
        if (isNaN(entryDate)) return;
        const start = periodStart(entryDate, unit);
        if (start > currentStart) return;
        if (start < earliest) earliest = start;
        const key = start.getTime();
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(entry);
      });

      const periods = [];
      for (let start = earliest; start <= currentStart; start = shiftPeriod(start, unit, 1)) {
        const entries = buckets.get(start.getTime()) || [];
        periods.push({ start, end: shiftPeriod(start, unit, 1), entries, metrics: trendMetrics(entries) });
      }
      return periods;
    }

    function selectedMetric() {
      return TREND_METRICS.find(m => m.key === trendsMetric) || TREND_METRICS[0];
    }

    function selectedRange() {
      const range = trendsRange[trendsPeriod];
      return TREND_RANGES[trendsPeriod].some(([value]) => value === range) ? range : '12';
    }

    // The best week/month ever for the charted metric (the earliest one on a tie).
    function buildTopTile(periods, unit) {
      const metric = selectedMetric();
      let topIndex = 0;
      periods.forEach((period, i) => {
        if (period.metrics[metric.key] > periods[topIndex].metrics[metric.key]) topIndex = i;
      });
      const top = periods[topIndex];
      const isCurrent = topIndex === periods.length - 1;

      const tile = document.createElement('button');
      tile.className = 'trend-tile trend-tile-top';
      tile.title = `See the reads from that ${unit}`;
      tile.innerHTML = `
        <span class="trend-tile-label">Top ${unit}</span>
        <span class="trend-tile-value">${top.metrics[metric.key]}</span>
        <span class="trend-tile-line">${formatPeriod(top, unit)}${isCurrent ? ` · this ${unit}!` : ''}</span>
        <span class="trend-tile-line muted">Most ${metric.noun} in any ${unit} · see reads ›</span>`;
      tile.addEventListener('click', () => openPeriodModal(periods, topIndex, unit));
      return tile;
    }

    function buildTrendChart(allPeriods, periods, unit, range) {
      const metric = selectedMetric();
      const values = periods.map(p => p.metrics[metric.key]);
      const completed = values.slice(0, -1);
      const average = completed.length ? completed.reduce((sum, v) => sum + v, 0) / completed.length : 0;
      const peak = Math.max(...values, average, 1);
      const step = niceStep(peak);
      const top = step * Math.ceil(peak / step);
      // Past this many bars the per-bar labels collide, so label month/year boundaries instead.
      const dense = periods.length > (unit === 'week' ? 13 : 24);
      // Index of periods[0] within allPeriods, so the pop-up can page through everything.
      const offset = allPeriods.length - periods.length;

      const chart = document.createElement('div');
      chart.className = 'trend-chart' + (dense ? ' dense' : '');

      const title = document.createElement('div');
      title.className = 'trend-chart-title';
      title.textContent = `${metric.label} per ${unit}, ` +
        (range === 'all' ? `all time (${periods.length} ${unit}s)` : `last ${periods.length} ${unit}s`);
      chart.appendChild(title);

      // The y-axis stays put while the bars scroll sideways on long ranges.
      const body = document.createElement('div');
      body.className = 'trend-body';
      const yAxis = document.createElement('div');
      yAxis.className = 'trend-yaxis';
      const scroller = document.createElement('div');
      scroller.className = 'trend-scroll';
      const canvas = document.createElement('div');
      canvas.className = 'trend-canvas';
      canvas.style.minWidth = (periods.length * TREND_MIN_COLUMN) + 'px';

      const plot = document.createElement('div');
      plot.className = 'trend-plot';
      for (let v = 0; v <= top; v += step) {
        const line = document.createElement('div');
        line.className = 'trend-gridline';
        line.style.bottom = (v / top * 100) + '%';
        plot.appendChild(line);
        const tick = document.createElement('span');
        tick.style.bottom = (v / top * 100) + '%';
        tick.textContent = v;
        yAxis.appendChild(tick);
      }

      const avgLine = document.createElement('div');
      avgLine.className = 'trend-average';
      avgLine.style.bottom = (average / top * 100) + '%';
      plot.appendChild(avgLine);

      const bars = document.createElement('div');
      bars.className = 'trend-bars';
      periods.forEach((period, i) => {
        const isCurrent = i === periods.length - 1;
        const col = document.createElement('div');
        col.className = 'trend-col';
        if (isCurrent) {
          const label = document.createElement('span');
          label.className = 'trend-bar-value';
          label.textContent = values[i];
          col.appendChild(label);
        }
        const bar = document.createElement('div');
        bar.className = 'trend-bar' + (isCurrent ? ' current' : '');
        bar.style.height = (values[i] / top * 100) + '%';
        col.appendChild(bar);
        attachTrendTooltip(col, period, unit, isCurrent);
        col.addEventListener('click', function() {
          if (col._tooltip) col._tooltip.remove();
          col._tooltip = null;
          openPeriodModal(allPeriods, offset + i, unit);
        });
        bars.appendChild(col);
      });
      plot.appendChild(bars);
      canvas.appendChild(plot);

      const labels = document.createElement('div');
      labels.className = 'trend-labels';
      periods.forEach((period, i) => {
        const label = document.createElement('span');
        label.textContent = periodAxisLabel(period, unit, i, dense);
        labels.appendChild(label);
      });
      canvas.appendChild(labels);

      scroller.appendChild(canvas);
      body.appendChild(yAxis);
      body.appendChild(scroller);
      chart.appendChild(body);

      const legend = document.createElement('div');
      legend.className = 'trend-legend';
      legend.innerHTML = `<span class="trend-legend-avg"></span> Average of the previous ${completed.length} ${unit}s: ` +
        `${formatAverage(average)}<span class="trend-legend-current"></span> This ${unit} (in progress)` +
        `<span class="trend-legend-hint">Click a bar to see its reads</span>`;
      chart.appendChild(legend);

      return chart;
    }

    function periodAxisLabel(period, unit, index, dense) {
      const shortYear = date => `'${String(date.getFullYear()).slice(2)}`;
      const monthName = date => date.toLocaleString('en-US', { month: 'short' });
      if (unit === 'week') {
        if (!dense) return formatShortDate(period.start);
        // Name the month on the week its 1st falls in.
        const lastDay = new Date(period.end);
        lastDay.setDate(lastDay.getDate() - 1);
        if (period.start.getDate() !== 1 && lastDay.getMonth() === period.start.getMonth()) return '';
        return lastDay.getMonth() === 0 ? `${monthName(lastDay)} ${shortYear(lastDay)}` : monthName(lastDay);
      }
      const month = period.start.getMonth();
      if (dense) {
        if (month === 0) return String(period.start.getFullYear());
        return month % 3 === 0 ? monthName(period.start) : '';
      }
      return index === 0 || month === 0 ? `${monthName(period.start)} ${shortYear(period.start)}` : monthName(period.start);
    }

    // "Oct 11 – Oct 17" (with the year when it isn't this one) or "October 2026".
    function formatPeriod(period, unit) {
      if (unit === 'month') {
        return period.start.toLocaleString('en-US', { month: 'long', year: 'numeric' });
      }
      const lastDay = new Date(period.end);
      lastDay.setDate(lastDay.getDate() - 1);
      const year = lastDay.getFullYear() === new Date().getFullYear() ? '' : `, ${lastDay.getFullYear()}`;
      return `${formatShortDate(period.start)} – ${formatShortDate(lastDay)}${year}`;
    }

    function attachTrendTooltip(col, period, unit, isCurrent) {
      col.addEventListener('mouseenter', function(e) {
        const tooltip = document.createElement('div');
        tooltip.className = 'custom-tooltip trend-tooltip';
        tooltip.innerHTML = `<div class='tooltip-date'>${formatPeriod(period, unit)}${isCurrent ? ' <span class="trend-tooltip-note">(so far)</span>' : ''}</div>` +
          TREND_METRICS.map(m =>
            `<div class="trend-tooltip-row${m.key === trendsMetric ? ' selected' : ''}"><span>${m.label}</span><span>${period.metrics[m.key]}</span></div>`
          ).join('') +
          (period.entries.length ? `<div class="trend-tooltip-hint">Click to see the reads</div>` : '');
        tooltip.style.left = (e.clientX + 12) + 'px';
        tooltip.style.top = (e.clientY + 12) + 'px';
        document.body.appendChild(tooltip);
        col._tooltip = tooltip;
      });
      col.addEventListener('mousemove', function(e) {
        if (col._tooltip) {
          col._tooltip.style.left = (e.clientX + 12) + 'px';
          col._tooltip.style.top = (e.clientY + 12) + 'px';
        }
      });
      col.addEventListener('mouseleave', function() {
        if (col._tooltip) col._tooltip.remove();
        col._tooltip = null;
      });
    }

    // Everything read in one week/month, newest first and grouped by day, with
    // prev/next to page through neighbouring periods.
    function openPeriodModal(periods, index, unit) {
      const period = periods[index];
      const isCurrent = index === periods.length - 1;
      const m = period.metrics;
      const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

      const modal = document.getElementById('period-modal');
      modal.innerHTML = `
        <div class="modal-content period-modal-content">
          <button class="modal-close" aria-label="Close">&times;</button>
          <h2>${formatPeriod(period, unit)}</h2>
          <div class="period-meta">
            <span>${plural(m.reads, 'read')} · ${plural(m.days, 'day')} read · ${plural(m.authors, 'author')}${isCurrent ? ' · so far' : ''}</span>
            <span class="period-nav">
              <button data-step="-1" ${index === 0 ? 'disabled' : ''}>‹ Prev ${unit}</button>
              <button data-step="1" ${isCurrent ? 'disabled' : ''}>Next ${unit} ›</button>
            </span>
          </div>
          <div class="period-list"></div>
        </div>
      `;

      const list = modal.querySelector('.period-list');
      if (period.entries.length === 0) {
        list.innerHTML = `<p class="period-empty">Nothing read this ${unit}.</p>`;
      }
      const sorted = period.entries.slice().sort((a, b) => new Date(b.date) - new Date(a.date));
      const perDay = new Map();
      sorted.forEach(entry => {
        const key = formatDate(new Date(entry.date));
        perDay.set(key, (perDay.get(key) || 0) + 1);
      });
      let lastDay = null;
      sorted.forEach(entry => {
        const entryDate = new Date(entry.date);
        const dayKey = formatDate(entryDate);
        if (dayKey !== lastDay) {
          lastDay = dayKey;
          const heading = document.createElement('div');
          heading.className = 'period-day';
          heading.textContent = entryDate.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) + ' ';
          const count = document.createElement('span');
          count.textContent = `(${perDay.get(dayKey)})`;
          heading.appendChild(count);
          list.appendChild(heading);
        }

        const row = document.createElement('div');
        row.className = 'five-star-entry period-entry';
        const link = document.createElement('a');
        link.className = 'five-star-title';
        link.href = entry.url || '#';
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = entry.title || 'Untitled';
        row.appendChild(link);
        const info = document.createElement('div');
        info.className = 'five-star-info';
        info.textContent = [entry.author ? `by ${entry.author}` : '', entry.website ? `on ${entry.website}` : '']
          .filter(Boolean).join(' ');
        if (entry.rating) {
          const stars = document.createElement('span');
          stars.className = 'period-rating';
          stars.textContent = '★'.repeat(entry.rating) + '☆'.repeat(5 - entry.rating);
          info.appendChild(stars);
        }
        row.appendChild(info);
        list.appendChild(row);
      });

      modal.querySelectorAll('.period-nav button').forEach(btn => {
        btn.onclick = () => openPeriodModal(periods, index + Number(btn.dataset.step), unit);
      });
      modal.querySelector('.modal-close').onclick = () => { modal.style.display = 'none'; };
      modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
      modal.style.display = 'flex';
    }

    // Start of the week (Sunday, matching the heatmap) or month containing `date`.
    function periodStart(date, period) {
      const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      if (period === 'week') start.setDate(start.getDate() - start.getDay());
      else start.setDate(1);
      return start;
    }

    function shiftPeriod(start, period, n) {
      const shifted = new Date(start);
      if (period === 'week') shifted.setDate(shifted.getDate() + 7 * n);
      else shifted.setMonth(shifted.getMonth() + n);
      return shifted;
    }

    function trendMetrics(entries) {
      const days = new Set();
      const authors = new Set();
      entries.forEach(entry => {
        days.add(formatDate(new Date(entry.date)));
        if (entry.author && entry.author.trim() !== '') {
          authors.add(entry.author.trim().toLowerCase());
        }
      });
      return { reads: entries.length, days: days.size, authors: authors.size };
    }

    // Smallest round gridline step that keeps the axis to four lines or fewer.
    function niceStep(max) {
      const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
      return steps.find(s => max / s <= 4) || Math.ceil(max / 4);
    }

    function formatAverage(n) {
      return Number.isInteger(n) ? String(n) : n.toFixed(1);
    }

    function formatShortDate(date) {
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }

    function readPref(key, fallback) {
      try {
        return localStorage.getItem(key) || fallback;
      } catch (err) {
        return fallback;
      }
    }

    function writePref(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch (err) {
        // Not remembering the choice is fine.
      }
    }

    // Helper function for formatting date (YYYY-MM-DD)
    function formatDate(date) {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
    
    // Helper function for formatting display date
    function formatDisplayDate(date) {
      const options = { year: 'numeric', month: 'short', day: 'numeric' };
      return date.toLocaleDateString('en-US', options);
    }
    
    // Helper function to filter blog entries by year filter
    function filterEntriesByYear(blogEntries, yearFilter) {
      const today = new Date();
      
      if (yearFilter === 'total') {
        // Show all entries (no filtering)
        return blogEntries;
      } else if (yearFilter !== null) {
        return blogEntries.filter(entry => {
          if (!entry.date) return false;
          const entryDate = new Date(entry.date);
          const entryYear = entryDate.getFullYear();
          if (entryYear !== yearFilter) return false;
          // If it's the current year, only include entries up to today
          if (yearFilter === today.getFullYear()) {
            return entryDate <= today;
          }
          return true;
        });
      } else {
        // Filter to last 365 days
        const oneYearAgo = new Date();
        oneYearAgo.setDate(today.getDate() - 365);
        return blogEntries.filter(entry => {
          if (!entry.date) return false;
          const entryDate = new Date(entry.date);
          return entryDate >= oneYearAgo && entryDate <= today;
        });
      }
    }
    
    // Modal logic for authors and websites
    function showModal(type, items, blogsByKey) {
      const modal = document.getElementById(type === 'authors' ? 'authors-modal' : 'websites-modal');
      // Helper to render a rating bar (0-5 scale)
      function renderRatingBar(rating) {
        const percent = Math.max(0, Math.min(100, (rating / 5) * 100));
        return `<span class='rating-bar-container' title='Average rating: ${rating.toFixed(2)}'>
          <span class='rating-bar-bg'></span>
          <span class='rating-bar-fill' style='width:${percent}%;'></span>
        </span>
        <span class='rating-bar-value'>${rating.toFixed(2)}/5</span>`;
      }
      // Compute stats for sorting
      const itemsWithStats = items.map(item => {
        const blogs = (blogsByKey[item.name] || []);
        let avgRating = 0;
        let fiveStarCount = 0;
        let lastRead = null;
        if (blogs.length > 0) {
          const sum = blogs.reduce((acc, b) => acc + (b.rating || 0), 0);
          avgRating = sum / blogs.length;
          fiveStarCount = blogs.filter(b => b.rating === 5).length;
          lastRead = blogs.reduce((latest, b) => {
            const d = b.date ? new Date(b.date) : null;
            return (!latest || (d && d > latest)) ? d : latest;
          }, null);
        }
        return {...item, avgRating, fiveStarCount, lastRead, blogs};
      });
      // Modal HTML with sort dropdown
      modal.innerHTML = `
        <div class="modal-content">
          <button class="modal-close" aria-label="Close">&times;</button>
          <h2>${type === 'authors' ? 'Authors' : 'Websites'}</h2>
          <div class="modal-sort-controls">
            <label for="modal-sort-select">Sort by:</label>
            <select id="modal-sort-select">
              <option value="most-read">Most Read</option>
              <option value="highest-avg">Highest Avg Rating</option>
              <option value="lowest-avg">Lowest Avg Rating</option>
              <option value="most-5star">Most 5★ Ratings</option>
              <option value="last-read">Last Read</option>
            </select>
          </div>
          <div class="toggle-list" id="modal-toggle-list"></div>
        </div>
      `;
      function renderList(sortType) {
        let sorted = [...itemsWithStats];
        switch (sortType) {
          case 'highest-avg':
            sorted.sort((a, b) => b.avgRating - a.avgRating || b.count - a.count || a.name.localeCompare(b.name));
            break;
          case 'lowest-avg':
            sorted.sort((a, b) => a.avgRating - b.avgRating || b.count - a.count || a.name.localeCompare(b.name));
            break;
          case 'most-5star':
            sorted.sort((a, b) => b.fiveStarCount - a.fiveStarCount || b.count - a.count || a.name.localeCompare(b.name));
            break;
          case 'last-read':
            sorted.sort((a, b) => {
              if (b.lastRead && a.lastRead) return b.lastRead - a.lastRead;
              if (b.lastRead) return 1;
              if (a.lastRead) return -1;
              return b.count - a.count || a.name.localeCompare(b.name);
            });
            break;
          case 'most-read':
          default:
            sorted.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
        }
        document.getElementById('modal-toggle-list').innerHTML = sorted.map(item => {
          let avgBar = item.avgRating ? renderRatingBar(item.avgRating) : '';
          let lastReadStr = item.lastRead ? `<span class='last-read' title='Last read'>${item.lastRead.toLocaleDateString()}</span>` : '';
          return `
            <details>
              <summary>${item.name} <span style='color:#888;font-size:13px;'>(${item.count})</span> ${avgBar} <span class='five-star-count' title='5-star ratings'>${item.fiveStarCount > 0 ? '★'.repeat(item.fiveStarCount) : ''}</span> ${lastReadStr}</summary>
              <ul class='toggle-blogs'>
                ${item.blogs.map(blog => {
                  let rating = blog.rating ? renderRatingBar(blog.rating) : '';
                  let url = blog.url || '#';
                  let title = blog.title || 'Untitled';
                  return `<li><a href='${url}' class='toggle-link' target='_blank' rel='noopener'>${title}</a> ${rating}</li>`;
                }).join('')}
              </ul>
            </details>
          `;
        }).join('');
      }
      renderList('most-read');
      document.getElementById('modal-sort-select').onchange = function(e) {
        renderList(e.target.value);
      };
      modal.style.display = 'flex';
      // Close logic
      modal.querySelector('.modal-close').onclick = () => { modal.style.display = 'none'; };
      modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
    }

    document.getElementById('show-authors').onclick = function(e) {
      e.preventDefault();
      // Filter entries by selected year
      const blogEntries = filterEntriesByYear(allBlogEntries, selectedYear);
      const authorCounts = {};
      const blogsByAuthor = {};
      blogEntries.forEach(entry => {
        if (entry.author && entry.author.trim() !== '') {
          // Split by comma, trim each author, and add the blog to each
          entry.author.split(/,|\/|\band\b/gi).map(a => a.trim()).forEach(authorName => {
            if (!authorName) return;
            authorCounts[authorName] = (authorCounts[authorName] || 0) + 1;
            if (!blogsByAuthor[authorName]) blogsByAuthor[authorName] = [];
            blogsByAuthor[authorName].push(entry);
          });
        }
      });
      const sortedAuthors = Object.entries(authorCounts)
        .map(([name, count]) => ({name, count}))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      showModal('authors', sortedAuthors, blogsByAuthor);
    };

    document.getElementById('show-websites').onclick = function(e) {
      e.preventDefault();
      // Filter entries by selected year
      const blogEntries = filterEntriesByYear(allBlogEntries, selectedYear);
      const websiteCounts = {};
      const blogsByWebsite = {};
      const websiteDisplayNames = {};
      blogEntries.forEach(entry => {
        if (entry.website && entry.website.trim() !== '') {
          const key = entry.website.trim().toLowerCase();
          websiteCounts[key] = (websiteCounts[key] || 0) + 1;
          if (!blogsByWebsite[key]) blogsByWebsite[key] = [];
          blogsByWebsite[key].push(entry);
          // Store the display name (first encountered)
          if (!websiteDisplayNames[key]) websiteDisplayNames[key] = entry.website.trim();
        }
      });
      const sortedWebsites = Object.entries(websiteCounts)
        .map(([key, count]) => ({name: websiteDisplayNames[key], count}))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      showModal('websites', sortedWebsites, blogsByWebsite);
    };

    document.getElementById('show-5star').onclick = function(e) {
      e.preventDefault();
      // Filter entries by selected year
      const blogEntries = filterEntriesByYear(allBlogEntries, selectedYear);
      const fiveStarArticles = blogEntries.filter(entry => entry.rating === 5);
      
      // Sort by date (most recent first)
      fiveStarArticles.sort((a, b) => {
        const dateA = a.date ? new Date(a.date) : new Date(0);
        const dateB = b.date ? new Date(b.date) : new Date(0);
        return dateB - dateA;
      });
      
      // Create modal content
      const modal = document.getElementById('5star-modal');
      modal.innerHTML = `
        <div class="modal-content">
          <button class="modal-close" aria-label="Close">&times;</button>
          <h2>5 Star Articles (${fiveStarArticles.length})</h2>
          <div class="five-star-list">
            ${fiveStarArticles.length > 0 ? 
              fiveStarArticles.map(entry => {
                const date = entry.date ? new Date(entry.date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : 'Unknown date';
                const author = entry.author ? `by ${entry.author}` : '';
                const website = entry.website ? `on ${entry.website}` : '';
                const info = [author, website].filter(Boolean).join(' ');
                return `
                  <div class="five-star-entry">
                    <a href="${entry.url || '#'}" class="five-star-title" target="_blank" rel="noopener">${entry.title || 'Untitled'}</a>
                    <div class="five-star-info">${info}</div>
                    <div class="five-star-date">${date}</div>
                  </div>
                `;
              }).join('') :
              '<p>No 5-star articles yet. Keep reading!</p>'
            }
          </div>
        </div>
      `;
      
      // Close logic
      modal.querySelector('.modal-close').onclick = () => { modal.style.display = 'none'; };
      modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
      modal.style.display = 'flex';
    };

    // Backup functionality (only if elements exist)
    const createBackupBtn = document.getElementById('create-backup');
    if (createBackupBtn) {
      createBackupBtn.onclick = function(e) {
        e.preventDefault();
        const btn = this;
        btn.disabled = true;
        btn.textContent = 'Creating Backup...';
        
        chrome.runtime.sendMessage({action: 'createBackup'}, function(response) {
          btn.disabled = false;
          btn.textContent = 'Create Backup';

          if (chrome.runtime.lastError) {
            alert('Backup failed: ' + chrome.runtime.lastError.message);
            return;
          }
          if (response && response.success) {
            alert('Backup created successfully! Check your Downloads folder.');
          } else {
            alert('Backup failed: ' + ((response && response.message) || 'Unknown error'));
          }
        });
      };
    }

    const restoreBackupBtn = document.getElementById('restore-backup');
    if (restoreBackupBtn) {
      restoreBackupBtn.onclick = function(e) {
        e.preventDefault();
        const restoreFile = document.getElementById('restore-file');
        if (restoreFile) restoreFile.click();
      };
    }

    const restoreFileInput = document.getElementById('restore-file');
    if (restoreFileInput) {
      restoreFileInput.onchange = function(e) {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = function(e) {
          const fileContent = e.target.result;
          
          if (confirm('This will replace all your current data. Are you sure you want to restore from backup?')) {
            chrome.runtime.sendMessage({
              action: 'restoreBackup',
              fileContent: fileContent
            }, function(response) {
              if (chrome.runtime.lastError) {
                alert('Restore failed: ' + chrome.runtime.lastError.message);
                return;
              }
              if (response && response.success) {
                alert(response.message + ' The page will reload.');
                window.location.reload();
              } else {
                alert('Restore failed: ' + ((response && response.message) || 'Unknown error'));
              }
            });
          }
        };
        reader.readAsText(file);
        
        // Reset the file input
        e.target.value = '';
      };
    }

    // Export functionality - Simple JSON export (much easier than CSV)
    const exportCsvBtn = document.getElementById('export-csv');
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener('click', function(e) {
        e.preventDefault();
        e.stopPropagation();
        
        // Get all blog entries
        const blogEntries = allBlogEntries;
        
        if (blogEntries.length === 0) {
          alert('No entries to export.');
          return false;
        }
        
        // Create export data object
        const exportData = {
          version: '1.0',
          exportDate: new Date().toISOString(),
          totalEntries: blogEntries.length,
          entries: blogEntries
        };
        
        // Convert to JSON string
        const jsonContent = JSON.stringify(exportData, null, 2);
        
        // Create blob
        const blob = new Blob([jsonContent], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        // Generate filename with current date
        const today = new Date();
        const dateStr = today.toISOString().split('T')[0]; // YYYY-MM-DD
        const filename = `reading-stats-${dateStr}.json`;
        
        // Create download link and trigger download (simpler approach)
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        
        // Clean up
        setTimeout(() => {
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        }, 100);
        
        return false;
      });
    }
  });