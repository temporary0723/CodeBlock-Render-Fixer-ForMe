/**
 * CodeBlock Render Fixer
 * 
 * Preserves rendered iframes when translation extensions replace message DOM content.
 * Instead of re-rendering, it saves and restores the existing iframes instantly.
 * 
 * v2.0: Improved matching logic for translation extensions that change code block content
 */

(function () {
    'use strict';

    const EXTENSION_NAME = 'CodeBlock-Render-Fixer';
    const DEBUG = false;

    function log(...args) {
        if (DEBUG) {
            console.log('[' + EXTENSION_NAME + ']', ...args);
        }
    }

    function isFrontend(content) {
        return ['html>', '<head>', '<body'].some(function(tag) { return content.includes(tag); });
    }

    // Storage for preserved iframes: messageId -> array of {codeHash, index, wrapperDiv, originalContent}
    var preservedIframes = {};

    function hashCode(str) {
        var hash = 0;
        for (var i = 0; i < str.length; i++) {
            var char = str.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash;
        }
        return hash.toString();
    }

    /**
     * Extract structural hash from code - ignores translatable text content
     * Focuses on HTML structure (tags, attributes) rather than text content
     */
    function getStructuralHash(content) {
        // Remove text between tags, keep only structure
        var structural = content.replace(/>([^<]+)</g, '><');
        // Normalize whitespace
        structural = structural.replace(/\s+/g, ' ').trim();
        return hashCode(structural);
    }

    function preserveIframes(mesTextEl, messageId) {
        var wrappers = mesTextEl.querySelectorAll('div.TH-render');
        if (wrappers.length === 0) return;

        preservedIframes[messageId] = [];

        wrappers.forEach(function(wrapper, index) {
            var iframe = wrapper.querySelector('iframe');
            var pre = wrapper.querySelector('pre');
            
            if (iframe && pre) {
                var codeContent = pre.textContent || '';
                var codeHash = hashCode(codeContent);
                var structuralHash = getStructuralHash(codeContent);
                
                // Clone the wrapper to preserve iframe state
                var clonedWrapper = wrapper.cloneNode(true);
                preservedIframes[messageId].push({
                    codeHash: codeHash,
                    structuralHash: structuralHash,
                    index: index,
                    wrapper: clonedWrapper,
                    originalWrapper: wrapper,
                    isFrontend: isFrontend(codeContent)
                });
                log('Preserved iframe for message', messageId, 'index:', index, 'hash:', codeHash, 'structural:', structuralHash);
            }
        });
    }

    function restoreIframes(mesTextEl, messageId) {
        if (!preservedIframes[messageId] || preservedIframes[messageId].length === 0) {
            return false;
        }

        var pres = mesTextEl.querySelectorAll('pre');
        var restored = false;
        var usedPreservedIndices = new Set();

        // First pass: Try exact hash matching
        pres.forEach(function(pre, preIndex) {
            var content = pre.textContent || '';
            if (!isFrontend(content)) return;

            // Check if already wrapped with working iframe
            var parent = pre.parentElement;
            if (parent && parent.classList.contains('TH-render') && parent.querySelector('iframe')) {
                return;
            }

            var codeHash = hashCode(content);
            var structuralHash = getStructuralHash(content);

            // Try exact hash match first
            for (var i = 0; i < preservedIframes[messageId].length; i++) {
                if (usedPreservedIndices.has(i)) continue;
                
                var preserved = preservedIframes[messageId][i];
                if (preserved.codeHash === codeHash) {
                    log('Exact hash match for message', messageId, 'index:', i);
                    restoreIframeToPreElement(pre, preserved, parent);
                    usedPreservedIndices.add(i);
                    restored = true;
                    return;
                }
            }

            // Try structural hash match (for translated content)
            for (var i = 0; i < preservedIframes[messageId].length; i++) {
                if (usedPreservedIndices.has(i)) continue;
                
                var preserved = preservedIframes[messageId][i];
                if (preserved.structuralHash === structuralHash && preserved.isFrontend) {
                    log('Structural hash match for message', messageId, 'index:', i);
                    restoreIframeToPreElement(pre, preserved, parent);
                    usedPreservedIndices.add(i);
                    restored = true;
                    return;
                }
            }
        });

        // Second pass: Index-based fallback for remaining unmatched frontend pre elements
        var frontendPreIndex = 0;
        pres.forEach(function(pre) {
            var content = pre.textContent || '';
            if (!isFrontend(content)) return;

            var parent = pre.parentElement;
            if (parent && parent.classList.contains('TH-render') && parent.querySelector('iframe')) {
                frontendPreIndex++;
                return;
            }

            // Find preserved iframe by index among unused ones
            for (var i = 0; i < preservedIframes[messageId].length; i++) {
                if (usedPreservedIndices.has(i)) continue;
                
                var preserved = preservedIframes[messageId][i];
                if (preserved.isFrontend && preserved.index === frontendPreIndex) {
                    log('Index-based match for message', messageId, 'preserved index:', i, 'pre index:', frontendPreIndex);
                    restoreIframeToPreElement(pre, preserved, parent);
                    usedPreservedIndices.add(i);
                    restored = true;
                    break;
                }
            }
            frontendPreIndex++;
        });

        // Third pass: Any remaining frontend iframe to any unmatched frontend pre (last resort)
        pres.forEach(function(pre) {
            var content = pre.textContent || '';
            if (!isFrontend(content)) return;

            var parent = pre.parentElement;
            if (parent && parent.classList.contains('TH-render') && parent.querySelector('iframe')) {
                return;
            }

            // Find any unused preserved frontend iframe
            for (var i = 0; i < preservedIframes[messageId].length; i++) {
                if (usedPreservedIndices.has(i)) continue;
                
                var preserved = preservedIframes[messageId][i];
                if (preserved.isFrontend) {
                    log('Fallback match for message', messageId, 'using preserved index:', i);
                    restoreIframeToPreElement(pre, preserved, parent);
                    usedPreservedIndices.add(i);
                    restored = true;
                    break;
                }
            }
        });

        if (restored) {
            // Clear preserved iframes for this message after restoration
            delete preservedIframes[messageId];
        }

        return restored;
    }

    function restoreIframeToPreElement(pre, preserved, parent) {
        // Create wrapper if needed
        if (!parent || !parent.classList.contains('TH-render')) {
            var newWrapper = document.createElement('div');
            newWrapper.className = 'TH-render';
            pre.parentNode.insertBefore(newWrapper, pre);
            newWrapper.appendChild(pre);
            parent = newWrapper;
        }

        // Copy iframe from preserved wrapper
        var preservedIframe = preserved.wrapper.querySelector('iframe');
        if (preservedIframe) {
            var existingIframe = parent.querySelector('iframe');
            if (existingIframe) {
                existingIframe.remove();
            }
            parent.appendChild(preservedIframe.cloneNode(true));
            
            // Hide the pre element like the original renderer does
            pre.classList.add('hidden!');
            
            // Handle collapse button if exists
            var collapseBtn = parent.querySelector('.TH-collapse-code-block-button');
            if (collapseBtn) {
                collapseBtn.classList.add('hidden!');
            }
        }
    }

    function setupObservers() {
        var chatEl = document.getElementById('chat');
        if (!chatEl) {
            log('Chat element not found, retrying in 1s...');
            setTimeout(setupObservers, 1000);
            return;
        }

        var debounceTimers = {};
        var observedElements = new WeakSet();

        function observeMesText(mesTextEl) {
            if (observedElements.has(mesTextEl)) {
                return;
            }
            observedElements.add(mesTextEl);
            
            var observer = new MutationObserver(function(mutations) {
                var dominated = false;
                
                // Check if this is a significant DOM change (not just iframe loading)
                mutations.forEach(function(mutation) {
                    if (mutation.removedNodes.length > 0) {
                        mutation.removedNodes.forEach(function(node) {
                            if (node.nodeType === Node.ELEMENT_NODE) {
                                // Check if a TH-render div was removed
                                if (node.classList && (node.classList.contains('TH-render') || node.querySelector && node.querySelector('.TH-render'))) {
                                    dominated = true;
                                }
                                // Or if it's a major content change
                                if (node.nodeName === 'P' || node.nodeName === 'PRE' || node.nodeName === 'DIV') {
                                    dominated = true;
                                }
                            }
                        });
                    }
                });

                if (!dominated) return;

                var mesEl = mesTextEl.closest('.mes');
                if (!mesEl) return;
                
                var messageId = mesEl.getAttribute('mesid');
                if (!messageId) return;

                // Immediately try to restore from preserved iframes
                if (restoreIframes(mesTextEl, messageId)) {
                    log('Instantly restored iframes for message:', messageId);
                    return;
                }

                // If no preserved iframes, fall back to re-render with debounce
                if (debounceTimers[messageId]) {
                    clearTimeout(debounceTimers[messageId]);
                }

                debounceTimers[messageId] = setTimeout(function() {
                    delete debounceTimers[messageId];
                    
                    var pres = mesTextEl.querySelectorAll('pre');
                    var needsRender = false;
                    
                    for (var i = 0; i < pres.length; i++) {
                        var pre = pres[i];
                        var content = pre.textContent || '';
                        
                        if (isFrontend(content)) {
                            var parentDiv = pre.parentElement;
                            if (!parentDiv || !parentDiv.classList.contains('TH-render')) {
                                needsRender = true;
                                break;
                            }
                            var iframe = parentDiv.querySelector('iframe');
                            if (!iframe) {
                                needsRender = true;
                                break;
                            }
                        }
                    }

                    if (needsRender) {
                        log('Fallback: triggering rerender for message:', messageId);
                        if (typeof TavernHelper !== 'undefined' && TavernHelper.refreshOneMessage) {
                            TavernHelper.refreshOneMessage(Number(messageId));
                        } else if (typeof eventSource !== 'undefined' && typeof event_types !== 'undefined') {
                            eventSource.emit(event_types.MESSAGE_UPDATED, Number(messageId));
                        }
                    }
                }, 100);
            });

            observer.observe(mesTextEl, {
                childList: true,
                subtree: true
            });

            // Also observe for beforeunload-like changes to preserve iframes
            var preserveObserver = new MutationObserver(function(mutations) {
                mutations.forEach(function(mutation) {
                    if (mutation.type === 'childList' && mutation.removedNodes.length > 0) {
                        var mesEl = mesTextEl.closest('.mes');
                        if (!mesEl) return;
                        var messageId = mesEl.getAttribute('mesid');
                        if (!messageId) return;

                        // Check if TH-render divs are about to be removed
                        mutation.removedNodes.forEach(function(node) {
                            if (node.nodeType === Node.ELEMENT_NODE) {
                                if ((node.classList && node.classList.contains('TH-render')) ||
                                    (node.querySelector && node.querySelector('.TH-render'))) {
                                    preserveIframes(mesTextEl, messageId);
                                }
                            }
                        });
                    }
                });
            });

            // Use a capturing approach - watch the parent
            var mesEl = mesTextEl.closest('.mes');
            if (mesEl) {
                preserveObserver.observe(mesEl, {
                    childList: true,
                    subtree: true
                });
            }
        }

        function observeAllMessages() {
            var mesTexts = chatEl.querySelectorAll('.mes .mes_text');
            mesTexts.forEach(function(el) {
                observeMesText(el);
            });
            log('Observing', mesTexts.length, 'messages');
        }

        var chatObserver = new MutationObserver(function(mutations) {
            mutations.forEach(function(mutation) {
                mutation.addedNodes.forEach(function(node) {
                    if (node.nodeType === Node.ELEMENT_NODE && node.classList && node.classList.contains('mes')) {
                        var mesText = node.querySelector('.mes_text');
                        if (mesText) {
                            observeMesText(mesText);
                        }
                    }
                });
            });
        });

        chatObserver.observe(chatEl, { childList: true });
        observeAllMessages();

        if (typeof eventSource !== 'undefined') {
            eventSource.on('chatLoaded', function() {
                log('Chat loaded, re-observing messages...');
                preservedIframes = {}; // Clear preserved iframes on chat change
                setTimeout(observeAllMessages, 500);
            });
        }

        log('Observers setup complete');
    }

    function init() {
        log('Extension loaded, waiting for TavernHelper...');
        
        function waitForTavernHelper() {
            if (typeof TavernHelper !== 'undefined') {
                log('TavernHelper found, setting up observers...');
                setTimeout(setupObservers, 1000);
            } else {
                setTimeout(waitForTavernHelper, 500);
            }
        }
        
        waitForTavernHelper();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
