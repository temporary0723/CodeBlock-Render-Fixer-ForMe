/**
 * CodeBlock Render Fixer
 * 
 * Renders frontend code blocks from the current DOM content (supports translated content).
 * When translation extensions update message DOM, this extension renders iframes based on
 * the CURRENT pre element content, not the original message text.
 * 
 * v3.0: Direct DOM-based rendering - renders translated code blocks correctly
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

    // Storage for preserved iframes: messageId -> array of {codeHash, wrapperDiv}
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
     * Create an iframe from code content (similar to TavernHelper's rendering)
     */
    function createIframeFromCode(codeContent) {
        var iframe = document.createElement('iframe');
        iframe.style.cssText = 'width: 100%; border: none; background: white;';
        iframe.sandbox = 'allow-scripts allow-same-origin';
        
        // Set srcdoc with the code content
        iframe.srcdoc = codeContent;
        
        // Auto-resize iframe based on content
        iframe.onload = function() {
            try {
                var doc = iframe.contentDocument || iframe.contentWindow.document;
                var height = doc.documentElement.scrollHeight || doc.body.scrollHeight;
                iframe.style.height = Math.max(height, 100) + 'px';
            } catch (e) {
                iframe.style.height = '300px';
            }
        };
        
        return iframe;
    }

    /**
     * Render a pre element as an iframe
     */
    function renderPreAsIframe(pre) {
        var content = pre.textContent || '';
        if (!isFrontend(content)) return false;

        var parent = pre.parentElement;
        
        // Check if already properly rendered
        if (parent && parent.classList.contains('TH-render')) {
            var existingIframe = parent.querySelector('iframe');
            if (existingIframe) {
                // Check if iframe content matches current pre content
                var currentHash = hashCode(content);
                var iframeHash = parent.getAttribute('data-code-hash');
                
                if (iframeHash === currentHash) {
                    return false; // Already correctly rendered
                }
                
                // Content changed - update iframe
                log('Content changed, updating iframe');
                existingIframe.remove();
            }
        } else {
            // Create wrapper
            var wrapper = document.createElement('div');
            wrapper.className = 'TH-render';
            pre.parentNode.insertBefore(wrapper, pre);
            wrapper.appendChild(pre);
            parent = wrapper;
        }

        // Create and insert new iframe
        var iframe = createIframeFromCode(content);
        parent.appendChild(iframe);
        parent.setAttribute('data-code-hash', hashCode(content));
        
        // Hide the pre element
        pre.classList.add('hidden!');
        
        log('Rendered iframe from DOM content');
        return true;
    }

    function preserveIframes(mesTextEl, messageId) {
        var wrappers = mesTextEl.querySelectorAll('div.TH-render');
        if (wrappers.length === 0) return;

        // Don't overwrite if already preserved
        if (preservedIframes[messageId] && preservedIframes[messageId].length > 0) {
            return;
        }

        preservedIframes[messageId] = [];

        wrappers.forEach(function(wrapper) {
            var iframe = wrapper.querySelector('iframe');
            var pre = wrapper.querySelector('pre');
            
            if (iframe && pre) {
                var codeContent = pre.textContent || '';
                var codeHash = hashCode(codeContent);
                
                var clonedWrapper = wrapper.cloneNode(true);
                preservedIframes[messageId].push({
                    codeHash: codeHash,
                    wrapper: clonedWrapper
                });
                log('Preserved iframe for message', messageId, 'hash:', codeHash);
            }
        });
    }

    function restoreOrRenderIframes(mesTextEl, messageId) {
        var pres = mesTextEl.querySelectorAll('pre');
        var anyChanged = false;

        pres.forEach(function(pre) {
            var content = pre.textContent || '';
            if (!isFrontend(content)) return;

            var parent = pre.parentElement;
            var codeHash = hashCode(content);

            // Check if already has working iframe with correct content
            if (parent && parent.classList.contains('TH-render')) {
                var existingIframe = parent.querySelector('iframe');
                var existingHash = parent.getAttribute('data-code-hash');
                
                if (existingIframe && existingHash === codeHash) {
                    return; // Already correct
                }
            }

            // Try to restore from preserved iframes (exact match only)
            var restored = false;
            if (preservedIframes[messageId]) {
                for (var i = 0; i < preservedIframes[messageId].length; i++) {
                    var preserved = preservedIframes[messageId][i];
                    if (preserved.codeHash === codeHash) {
                        log('Restoring preserved iframe for message', messageId);
                        
                        if (!parent || !parent.classList.contains('TH-render')) {
                            var wrapper = document.createElement('div');
                            wrapper.className = 'TH-render';
                            pre.parentNode.insertBefore(wrapper, pre);
                            wrapper.appendChild(pre);
                            parent = wrapper;
                        }

                        var preservedIframe = preserved.wrapper.querySelector('iframe');
                        if (preservedIframe) {
                            var existingIframe = parent.querySelector('iframe');
                            if (existingIframe) existingIframe.remove();
                            
                            parent.appendChild(preservedIframe.cloneNode(true));
                            parent.setAttribute('data-code-hash', codeHash);
                            pre.classList.add('hidden!');
                            
                            restored = true;
                            anyChanged = true;
                        }
                        break;
                    }
                }
            }

            // If not restored, render directly from DOM content
            if (!restored) {
                if (renderPreAsIframe(pre)) {
                    anyChanged = true;
                }
            }
        });

        // Clear preserved iframes
        delete preservedIframes[messageId];

        return anyChanged;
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
            
            // Initial render check
            var mesEl = mesTextEl.closest('.mes');
            if (mesEl) {
                var messageId = mesEl.getAttribute('mesid');
                if (messageId) {
                    setTimeout(function() {
                        restoreOrRenderIframes(mesTextEl, messageId);
                    }, 100);
                }
            }
            
            var observer = new MutationObserver(function(mutations) {
                var dominated = false;
                
                mutations.forEach(function(mutation) {
                    if (mutation.removedNodes.length > 0) {
                        mutation.removedNodes.forEach(function(node) {
                            if (node.nodeType === Node.ELEMENT_NODE) {
                                if (node.classList && (node.classList.contains('TH-render') || (node.querySelector && node.querySelector('.TH-render')))) {
                                    dominated = true;
                                }
                                if (node.nodeName === 'P' || node.nodeName === 'PRE' || node.nodeName === 'DIV') {
                                    dominated = true;
                                }
                            }
                        });
                    }
                    if (mutation.addedNodes.length > 0) {
                        mutation.addedNodes.forEach(function(node) {
                            if (node.nodeType === Node.ELEMENT_NODE) {
                                if (node.nodeName === 'PRE' || (node.querySelector && node.querySelector('pre'))) {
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

                if (debounceTimers[messageId]) {
                    clearTimeout(debounceTimers[messageId]);
                }

                debounceTimers[messageId] = setTimeout(function() {
                    delete debounceTimers[messageId];
                    restoreOrRenderIframes(mesTextEl, messageId);
                }, 50);
            });

            observer.observe(mesTextEl, {
                childList: true,
                subtree: true
            });

            // Preserve iframes before DOM changes
            var preserveObserver = new MutationObserver(function(mutations) {
                mutations.forEach(function(mutation) {
                    if (mutation.type === 'childList' && mutation.removedNodes.length > 0) {
                        var mesEl = mesTextEl.closest('.mes');
                        if (!mesEl) return;
                        var messageId = mesEl.getAttribute('mesid');
                        if (!messageId) return;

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
                preservedIframes = {};
                setTimeout(observeAllMessages, 500);
            });
        }

        log('Observers setup complete');
    }

    function init() {
        log('Extension loaded, setting up observers...');
        
        // Wait for DOM to be ready
        function waitForChat() {
            var chatEl = document.getElementById('chat');
            if (chatEl) {
                setTimeout(setupObservers, 500);
            } else {
                setTimeout(waitForChat, 500);
            }
        }
        
        waitForChat();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
