// src/hooks/useScrollProgress.js
// FIXED: Scroll progress calculation that works with .scroll-container

import { useState, useEffect, useRef, useCallback } from 'react';
import { isSectionInFlow } from '../navigation/projectSectionsFlow';

/**
 * FIXED: Enhanced scroll progress hook that works with scroll container
 */
export const useScrollProgress = (options = {}) => {
  const {
    containerSelector = '.scroll-container',
    throttleMs = 16,
    debounceMs = 100,
    includeVelocity = true,
    debugMode = false
  } = options;

  // State
  const [scrollProgress, setScrollProgress] = useState(0);
  const [rawScrollProgress, setRawScrollProgress] = useState(0);
  const [isScrolling, setIsScrolling] = useState(false);
  const [containerHeight, setContainerHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [currentSection, setCurrentSection] = useState(null);
  const [velocity, setVelocity] = useState(0);
  // A ref, not state. As state it was a dependency of calculateScrollProgress,
  // so every flip gave handleScroll a new identity, re-ran the listener effect
  // below, and that effect's initial handleScroll() snapped again: true, false
  // 300ms later, true again, forever. Idle, that re-rendered the whole content
  // layer and the canvas (and rebuilt the composer's passes) ~6 times a second.
  // Nothing renders from it; it only gates the quantizing below.
  const isSnappingRef = useRef(false);
  const snapTimeoutRef = useRef(null);

  // Refs
  const scrollContainerRef = useRef(null);
  const lastScrollTop = useRef(0);
  const lastTimestamp = useRef(Date.now());
  const scrollListenerRef = useRef(null);
  const resizeListenerRef = useRef(null);

  /**
   * Throttle function optimized for container scrolling
   */
  const throttle = useCallback((func, limit) => {
    let inThrottle;
    return function() {
      const args = arguments;
      const context = this;
      if (!inThrottle) {
        func.apply(context, args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    };
  }, []);

  /**
   * Debounce function for scroll end detection
   */
  const debounce = useCallback((func, wait) => {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }, []);

  /**
   * Calculate container dimensions
   */
  const updateContainerDimensions = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    
    const containerRect = container.getBoundingClientRect();
    const scrollHeight = container.scrollHeight;
    
    setContainerHeight(containerRect.height);
    setContentHeight(scrollHeight);
    
    // if (debugMode) {
    //   if (import.meta.env.DEV) console.log('📏 Container dimensions updated:', {
    //     containerHeight: containerRect.height,
    //     contentHeight: scrollHeight,
    //     scrollableHeight: scrollHeight - containerRect.height
    //   });
    // }
  }, [debugMode]);

  /**
   * FIXED: Calculate scroll progress relative to container
   */
  const calculateScrollProgress = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return 0;
    
    const scrollTop = container.scrollTop;
    const maxScroll = Math.max(container.scrollHeight - container.clientHeight, 1);
    let progress = Math.min(Math.max(scrollTop / maxScroll, 0), 1);
    
    // DEBUG: Log scroll calculation
    // if (debugMode) {
    //   if (import.meta.env.DEV) console.log('📏 Scroll Debug:', {
    //     scrollTop,
    //     maxScroll,
    //     rawProgress: progress,
    //     containerHeight: container.clientHeight,
    //     contentHeight: container.scrollHeight
    //   });
    // }

    // Detect snapping by checking for small movements
    const scrollDelta = Math.abs(scrollTop - lastScrollTop.current);
    const isLikelySnapped = scrollDelta < 5;
    
    if (isLikelySnapped && !isSnappingRef.current) {
      // Quantize progress to clean values when snapped
      const sections = Array.from(container.querySelectorAll('.scroll-section')).filter(isSectionInFlow);
      if (sections.length > 0) {
        let closestSectionIndex = 0;
        let minDistance = Infinity;
        
        sections.forEach((section, index) => {
          const sectionTop = section.offsetTop;
          const distance = Math.abs(scrollTop - sectionTop);
          if (distance < minDistance) {
            minDistance = distance;
            closestSectionIndex = index;
          }
        });
        
        // If very close to a section (snapped), use quantized progress
        if (minDistance < 50) {
          const quantizedProgress = closestSectionIndex / Math.max(sections.length - 1, 1);
          progress = quantizedProgress;
          
          if (!isSnappingRef.current) {
            isSnappingRef.current = true;
            clearTimeout(snapTimeoutRef.current);
            snapTimeoutRef.current = setTimeout(() => { isSnappingRef.current = false; }, 300);
          }
          
        //   if (debugMode) {
        //     if (import.meta.env.DEV) console.log(`📍 Snapped to section ${closestSectionIndex}, progress: ${Math.round(progress * 100)}%`);
        //   }
        }
      }
    }
    
    return progress;
  }, []);

  const calculateRawScrollProgress = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return 0;

    const scrollTop = container.scrollTop;
    const maxScroll = Math.max(container.scrollHeight - container.clientHeight, 1);
    return Math.min(Math.max(scrollTop / maxScroll, 0), 1);
  }, []);

  /**
   * Update velocity calculation
   */
  const updateVelocity = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    
    const currentScrollTop = container.scrollTop;
    const currentTime = Date.now();
    
    const deltaY = Math.abs(currentScrollTop - lastScrollTop.current);
    const deltaTime = Math.max(currentTime - lastTimestamp.current, 1);
    
    const currentVelocity = deltaY / deltaTime; // pixels per ms
    setVelocity(currentVelocity);

    lastScrollTop.current = currentScrollTop;
    lastTimestamp.current = currentTime;
  }, []);

  /**
   * Determine current section
   */
  const determineCurrentSection = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return null;
    
    const sections = Array.from(container.querySelectorAll('.scroll-section')).filter(isSectionInFlow);
    const scrollTop = container.scrollTop;
    
    let currentSectionId = null;
    let minDistance = Infinity;
    
    sections.forEach((section) => {
      const sectionTop = section.offsetTop;
      const distance = Math.abs(scrollTop - sectionTop);
      
      if (distance < minDistance) {
        minDistance = distance;
        currentSectionId = section.id;
      }
    });
    
    return currentSectionId;
  }, []);

  /**
   * Measures where the container is: progress, raw progress and the section on
   * screen. React bails out of each set when the value hasn't changed.
   */
  const measure = useCallback(() => {
    setRawScrollProgress(calculateRawScrollProgress());
    setScrollProgress(calculateScrollProgress());
    setCurrentSection(determineCurrentSection());
  }, [calculateRawScrollProgress, calculateScrollProgress, determineCurrentSection]);

  /**
   * FIXED: Handle scroll events on the container
   */
  const handleScroll = useCallback(() => {
    measure();
    setIsScrolling(true);

    // Update velocity if enabled
    if (includeVelocity) {
      updateVelocity();
    }
  }, [measure, includeVelocity, updateVelocity]);

  /**
   * Handle scroll end. Measures once more: the scroll handler is throttled
   * (leading edge only), so the last event of a scroll can fall inside the
   * window and never be read.
   */
  const handleScrollEnd = useCallback(() => {
    setIsScrolling(false);
    measure();

    if (debugMode && import.meta.env.DEV) {
      console.log('📜 Container scroll ended at:', {
        scrollTop: scrollContainerRef.current?.scrollTop,
        wasSnapping: isSnappingRef.current
      });
    }
  }, [measure, debugMode]);

  /**
   * Handle container resize
   */
  const handleResize = useCallback(() => {
    updateContainerDimensions();
    measure();
  }, [updateContainerDimensions, measure]);

  // The listeners below are attached once and call the latest handlers through
  // these refs, so a handler changing identity never re-subscribes them (see
  // isSnappingRef for the loop that used to cause).
  const handleScrollRef = useRef(handleScroll);
  const handleScrollEndRef = useRef(handleScrollEnd);
  const handleResizeRef = useRef(handleResize);
  handleScrollRef.current = handleScroll;
  handleScrollEndRef.current = handleScrollEnd;
  handleResizeRef.current = handleResize;

  /**
   * FIXED: Set up event listeners on the scroll container
   */
  useEffect(() => {
    let cleanup = null;
    let retryFrame = null;
    let retries = 0;

    const attach = () => {
      const container = document.querySelector(containerSelector);
      if (!container) {
        // Mounted in the same commit as the content layer, so this should not
        // happen; if it ever does, look again next frame rather than never.
        if (retries++ < 120) retryFrame = requestAnimationFrame(attach);
        else if (import.meta.env.DEV) console.error(`Scroll container not found: ${containerSelector}`);
        return;
      }

      scrollContainerRef.current = container;
      updateContainerDimensions();

      const throttledScroll = throttle(() => handleScrollRef.current(), throttleMs);
      const debouncedScrollEnd = debounce(() => handleScrollEndRef.current(), debounceMs);
      const scrollHandler = () => {
        throttledScroll();
        debouncedScrollEnd();
      };
      const throttledResize = throttle(() => handleResizeRef.current(), 100);

      container.addEventListener('scroll', scrollHandler, { passive: true });
      window.addEventListener('resize', throttledResize, { passive: true });
      scrollListenerRef.current = scrollHandler;
      resizeListenerRef.current = throttledResize;

      // The page's length changes without a scroll event when the project
      // sections come into or go out of the flow (projectSectionsFlow) with the
      // section on screen held still, which moves progress. Re-measure when the
      // content's size changes.
      let resizeObserver = null;
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => handleResizeRef.current());
        resizeObserver.observe(container);
        if (container.firstElementChild) resizeObserver.observe(container.firstElementChild);
      }

      // Initial calculation
      handleScrollRef.current();

      cleanup = () => {
        container.removeEventListener('scroll', scrollHandler);
        window.removeEventListener('resize', throttledResize);
        resizeObserver?.disconnect();
      };
    };

    attach();

    return () => {
      if (retryFrame != null) cancelAnimationFrame(retryFrame);
      cleanup?.();
      clearTimeout(snapTimeoutRef.current);
    };
  }, [containerSelector, throttleMs, debounceMs, throttle, debounce, updateContainerDimensions]);

  /**
   * Enhanced zone progress calculation
   */
  const getZoneProgress = useCallback((zoneName, zones) => {
    const zone = zones[zoneName];
    if (!zone) return 0;
    
    let zoneProgress = Math.max(0, Math.min(1, 
      (scrollProgress - zone.start) / (zone.end - zone.start)
    ));
    
    // Quantize zone progress when snapping
    if (isSnappingRef.current) {
      zoneProgress = Math.round(zoneProgress * 4) / 4; // Snap to quarters
    }
    
    return zoneProgress;
  }, [scrollProgress]);

  /**
   * Check if in zone
   */
  const isInZone = useCallback((zoneName, zones) => {
    const zone = zones[zoneName];
    if (!zone) return false;
    return scrollProgress >= zone.start && scrollProgress <= zone.end;
  }, [scrollProgress]);

  /**
   * Get current zone
   */
  const getCurrentZone = useCallback((zones) => {
    for (const [zoneName, zone] of Object.entries(zones)) {
      if (scrollProgress >= zone.start && scrollProgress <= zone.end) {
        return {
          name: zoneName,
          progress: getZoneProgress(zoneName, zones),
          zone: zone,
          isSnapped: isSnappingRef.current
        };
      }
    }
    return null;
  }, [scrollProgress, getZoneProgress]);

  /**
   * FIXED: Scroll to progress within container
   */
  const scrollToProgress = useCallback((targetProgress, behavior = 'smooth') => {
    const container = scrollContainerRef.current;
    if (!container) return;
    
    const maxScroll = container.scrollHeight - container.clientHeight;
    const targetScrollTop = targetProgress * maxScroll;
    
    if (behavior === 'auto') {
      // CSS can force smooth scrolling; set scrollTop directly for instant jumps.
      container.scrollTop = targetScrollTop;
      return;
    }

    container.scrollTo({
      top: targetScrollTop,
      behavior: behavior
    });
  }, []);

  /**
   * Scroll to zone
   */
  const scrollToZone = useCallback((zoneName, zones, behavior = 'smooth') => {
    const zone = zones[zoneName];
    if (!zone) {
      if (import.meta.env.DEV) console.warn(`Zone "${zoneName}" not found`);
      return;
    }
    
    scrollToProgress(zone.start, behavior);
  }, [scrollToProgress]);

  return {
    // Current state
    scrollProgress,
    rawScrollProgress,
    isScrolling,
    velocity: includeVelocity ? velocity : 0,
    isSnapping: isSnappingRef.current,
    currentSection,
    
    // Container info
    containerHeight,
    contentHeight,
    maxScroll: Math.max(contentHeight - containerHeight, 0),
    scrollContainer: scrollContainerRef.current,
    
    // Zone utilities
    getZoneProgress,
    isInZone,
    getCurrentZone,
    
    // Navigation
    scrollToProgress,
    scrollToZone,
    
    // Utilities
    isFastScrolling: velocity > (isSnappingRef.current ? 20 : 50),
    scrollDirection: velocity > 0 ? 'down' : 'up',
    
    // Debug info
    debugInfo: debugMode ? {
      scrollTop: scrollContainerRef.current?.scrollTop || 0,
      progress: Math.round(scrollProgress * 100) + '%',
      velocity: Math.round(velocity * 1000) / 1000,
      containerHeight,
      contentHeight,
      isScrolling,
      isSnapping: isSnappingRef.current,
      currentSection,
      hasContainer: !!scrollContainerRef.current
    } : null
  };
};
