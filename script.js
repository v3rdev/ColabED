import { BusyTexRunner, PdfLatex } from 'https://cdn.jsdelivr.net/npm/texlyre-busytex@1.4.0/+esm';

document.addEventListener("DOMContentLoaded", () => {
    const btnCompile = document.getElementById("btn-compile-real");
    const btnCancelEdit = document.getElementById("btn-cancel-edit");
    const postTitleInput = document.getElementById("post-title");
    const latexPreamble = document.getElementById("latex-preamble");
    const latexBody = document.getElementById("latex-body");
    const latexBibliography = document.getElementById("latex-bibliography");
    const feedContainer = document.getElementById("feed-container");
    const editorSection = document.getElementById("editor-section");
    if (!btnCompile) return;

    postTitleInput.addEventListener('focus', () => {
        editorSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    // ==========================================
    // 1. AUTO-RESIZE
    // ==========================================
    function autoResize(textarea) {
        if (!textarea) return;
        textarea.style.height = 'auto'; 
        textarea.style.height = textarea.scrollHeight + 'px'; 
    }

    latexPreamble.addEventListener('input', () => autoResize(latexPreamble));
    latexBody.addEventListener('input', () => autoResize(latexBody));
    latexBibliography.addEventListener('input', () => autoResize(latexBibliography));

    function setupEditorShortcuts(textarea) {
        textarea.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;

        event.preventDefault();

        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const value = textarea.value;
        const indentation = '    ';
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        let lineEnd = value.indexOf('\n', end);
        if (lineEnd === -1) lineEnd = value.length;

        const block = value.slice(lineStart, lineEnd);

        if (event.shiftKey) {
            let removedAtStart = 0;
            let removedAtEnd = 0;
            let blockOffset = 0;
            const lines = block.split('\n').map((line) => {
                let removable = 0;

                if (line.startsWith(indentation)) {
                    removable = indentation.length;
                } else if (line.startsWith('\t')) {
                    removable = 1;
                } else {
                    const spaces = line.match(/^ */)?.[0].length || 0;
                    removable = Math.min(spaces, indentation.length);
                }

                const lineStartInDocument = lineStart + blockOffset;
                const lineEndInDocument = lineStartInDocument + line.length;
                if (lineStartInDocument < start) removedAtStart += removable;
                if (lineStartInDocument < end) removedAtEnd += removable;

                blockOffset += line.length + 1;
                return line.slice(removable);
            });

            const nextValue = value.slice(0, lineStart)
                + lines.join('\n')
                + value.slice(lineEnd);

            textarea.value = nextValue;
            textarea.selectionStart = Math.max(lineStart, start - removedAtStart);
            textarea.selectionEnd = Math.max(textarea.selectionStart, end - removedAtEnd);
        } else if (start !== end) {
            const indentedBlock = block
                .split('\n')
                .map((line) => indentation + line)
                .join('\n');

            textarea.setRangeText(indentedBlock, lineStart, lineEnd, 'preserve');
            textarea.selectionStart = start + indentation.length;
            textarea.selectionEnd = end + indentation.length * block.split('\n').length;
        } else {
            textarea.setRangeText(indentation, start, end, 'end');
        }

        textarea.dispatchEvent(new Event('input'));
        autoResize(textarea);
        });

        textarea.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter') return;
            if (textarea.selectionStart !== textarea.selectionEnd) return;

            event.preventDefault();

            const start = textarea.selectionStart;
            const value = textarea.value;
            const lineStart = value.lastIndexOf('\n', start - 1) + 1;
            const currentLine = value.slice(lineStart, start);
            const indentation = currentLine.match(/^\s*/)?.[0] || '';

            textarea.setRangeText('\n' + indentation, start, start, 'end');
            textarea.dispatchEvent(new Event('input'));
            autoResize(textarea);
        });
    }

    setupEditorShortcuts(latexBody);

    autoResize(latexPreamble);
    autoResize(latexBody); 
    autoResize(latexBibliography);

    // ==========================================
    // 2. SALVAMENTO AUTOMÁTICO
    // ==========================================
    function saveDraftToStorage() {
        localStorage.setItem('colabedp_draft', JSON.stringify({
            title: postTitleInput.value,
            preamble: latexPreamble.value,
            body: latexBody.value,
            bib: latexBibliography.value
        }));
    }

    postTitleInput.addEventListener('input', saveDraftToStorage);
    latexPreamble.addEventListener('input', saveDraftToStorage);
    latexBody.addEventListener('input', saveDraftToStorage);
    latexBibliography.addEventListener('input', saveDraftToStorage);

    const savedDraft = localStorage.getItem('colabedp_draft');
    if (savedDraft) {
        try {
            const draft = JSON.parse(savedDraft);
            postTitleInput.value = draft.title || "";
            latexPreamble.value = draft.preamble || "";
            latexBody.value = draft.body || "";
            latexBibliography.value = draft.bib || "";
            setTimeout(() => {
                autoResize(latexPreamble);
                autoResize(latexBody);
                autoResize(latexBibliography);
            }, 100);
        } catch (e) { console.error("Erro ao carregar rascunho", e); }
    }

    // ==========================================
    // 3. CONTROLE DE ANIMAÇÃO DOS ACORDEÕES (EDITOR)
    // ==========================================
    document.querySelectorAll('details.editor-group').forEach(details => {
        const summary = details.querySelector('summary');
        const wrapper = details.querySelector('.details-wrapper');
        
        wrapper.style.gridTemplateRows = '0fr';

        summary.addEventListener('click', (e) => {
            e.preventDefault(); 
            
            if (details.classList.contains('is-open')) {
                details.classList.remove('is-open');
                wrapper.style.gridTemplateRows = '0fr';
                setTimeout(() => {
                    if (!details.classList.contains('is-open')) details.removeAttribute('open');
                }, 300); 
            } else {
                details.setAttribute('open', ''); 
                details.classList.add('is-open');
                requestAnimationFrame(() => {
                    wrapper.style.gridTemplateRows = '1fr';
                    setTimeout(() => {
                        autoResize(latexPreamble);
                        autoResize(latexBibliography);
                    }, 350); 
                });
            }
        });
    });

    // ==========================================
    // 4. LÓGICA DO APLICATIVO
    // ==========================================
    let runner = null;
    let editingPostId = null; 
    let editingComment = null;
    let commentCompiling = false;
    let postCompiling = false;
    const postHistory = []; 
    let postHeaderScrollFrame = null;
    let lastSuccessfulNewPost = null;
    let moveMessageElement = null;
    let moveMessageTimeout = null;

    function formatDateWithoutSeconds(date = new Date()) {
        return date.toLocaleString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    const apiBase = (
        document.querySelector('meta[name="colabed-api"]')?.content
        || window.COLABED_API_URL
        || ""
    ).replace(/\/$/, "");

    async function apiRequest(path, options = {}) {
        if (!apiBase) return null;
        const response = await fetch(`${apiBase}${path}`, {
            ...options,
            headers: {
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        });
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || `Erro da API (${response.status}).`);
        }
        if (response.status === 204) return null;
        return response.json();
    }

    async function loadPersistedPosts() {
        if (!apiBase) return;
        try {
            const persistedPosts = await apiRequest("/api/posts");
            if (!Array.isArray(persistedPosts) || persistedPosts.length === 0) return;

            for (const persistedPost of persistedPosts) {
                if (postHistory.some(post => post.id === persistedPost.id)) continue;

                const post = {
                    id: persistedPost.id,
                    title: persistedPost.title,
                    author: persistedPost.author,
                    preamble: persistedPost.preamble,
                    body: persistedPost.body,
                    bib: persistedPost.bib || "",
                    bibOpen: persistedPost.bibOpen,
                    comments: persistedPost.comments || []
                };
                postHistory.push(post);

                const containerId = `pdf-render-${persistedPost.id}`;
                const displayCode = post.bibOpen
                    ? `${post.body.trim()}\n\n${post.bib.trim()}`
                    : post.body.trim();
                const postCard = document.createElement("div");
                postCard.className = "post-card";
                postCard.setAttribute("data-post-id", persistedPost.id);
                postCard.innerHTML = `
                    <div class="post-header">
                        <div class="post-title-group">
                            <h3 class="post-title"></h3>
                            <span class="post-author"></span>
                        </div>
                        <div class="post-actions">
                            <span class="post-date">${persistedPost.createdAt ? formatDateWithoutSeconds(new Date(persistedPost.createdAt)) : ""}</span>
                            <button class="btn-move-up" data-id="${persistedPost.id}" title="Mover para cima" aria-label="Mover postagem para cima">↑</button>
                            <button class="btn-show-code" data-id="${persistedPost.id}">Mostrar Código LaTeX</button>
                            <button class="btn-edit" data-id="${persistedPost.id}">Editar</button>
                            <button class="btn-delete-post" data-id="${persistedPost.id}">Apagar</button>
                            <button class="btn-toggle-post" data-id="${persistedPost.id}" title="Minimizar">▲</button>
                        </div>
                    </div>
                    <div class="post-collapsible">
                        <div class="post-collapsible-inner">
                            <div class="post-body-paper" id="${containerId}">
                                <p style="color: var(--text-muted); font-weight: 500;">Renderizando páginas...</p>
                            </div>
                            <div class="latex-source-wrapper">
                                <div class="latex-source-container" id="source-${persistedPost.id}">
                                    <pre><code></code></pre>
                                </div>
                            </div>
                            <div class="code-toggle-container">
                                <button class="btn-comment" data-id="${persistedPost.id}">Comentar</button>
                                <button class="btn-toggle-comments" data-id="${persistedPost.id}" style="display: none;">Expandir comentários</button>
                            </div>
                            <div class="comment-editor-wrapper">
                                <div class="comment-editor-inner">
                                    <textarea class="comment-input" placeholder="Digite seu comentário em LaTeX..." spellcheck="false"></textarea>
                                    <button class="btn-post-comment" data-id="${persistedPost.id}">Postar comentário</button>
                                </div>
                            </div>
                            <div class="comments-container"></div>
                        </div>
                    </div>
                `;
                postCard.querySelector(".post-title").textContent = post.title;
                postCard.querySelector(".post-author").textContent = post.author;
                postCard.querySelector(".latex-source-container code").textContent = displayCode;
                setupEditorShortcuts(postCard.querySelector(".comment-input"));
                feedContainer.append(postCard);

                for (const comment of post.comments) {
                    const commentCard = document.createElement("article");
                    commentCard.className = "comment-card";
                    commentCard.setAttribute("data-comment-id", comment.id);
                    commentCard.innerHTML = `
                        <div class="comment-meta">
                            <div class="comment-author-date"><strong></strong><span></span></div>
                            <div class="comment-actions">
                                <button class="btn-comment-show-code" data-comment-id="${comment.id}">Mostrar Código LaTeX</button>
                                <button class="btn-comment-edit" data-post-id="${persistedPost.id}" data-comment-id="${comment.id}">Editar</button>
                                <button class="btn-comment-toggle" data-comment-id="${comment.id}" title="Minimizar">▲</button>
                            </div>
                        </div>
                        <div class="comment-collapsible">
                            <div class="comment-collapsible-inner">
                                <div class="comment-pdf" id="comment-pdf-${persistedPost.id}-${comment.id}"></div>
                                <div class="comment-code-wrapper"><div class="comment-code-container"><pre><code></code></pre></div></div>
                            </div>
                        </div>
                    `;
                    commentCard.querySelector("strong").textContent = comment.author;
                    commentCard.querySelector(".comment-author-date span").textContent =
                        comment.date ? formatDateWithoutSeconds(new Date(comment.date)) : "";
                    commentCard.querySelector(".comment-code-container code").textContent = comment.text;
                    postCard.querySelector(".comments-container").append(commentCard);
                    const commentPdf = commentCard.querySelector(".comment-pdf");
                    const commentTex = `${post.preamble}\n\\begin{document}\n${comment.text}\n\\end{document}`.trim();
                    if (!runner) {
                        const basePath = new URL("./busytex/", window.location.href).href;
                        const preloadPath = new URL("./busytex/texlive-basic.js", window.location.href).href;
                        runner = new BusyTexRunner({
                            busytexBasePath: basePath,
                            preloadDataPackages: [preloadPath],
                            verbose: false
                        });
                        await runner.initialize();
                    }
                    const commentResult = await new PdfLatex(runner).compile({ input: commentTex });
                    if (commentResult.success && commentResult.pdf?.length) {
                        await renderPdf(commentResult.pdf, `comment-pdf-${persistedPost.id}-${comment.id}`);
                    }
                }

                const texCode = `${post.preamble}\n\\begin{document}\n${post.body}\n${post.bibOpen ? post.bib : ""}\n\\end{document}`.trim();
                if (!runner) {
                    const basePath = new URL("./busytex/", window.location.href).href;
                    const preloadPath = new URL("./busytex/texlive-basic.js", window.location.href).href;
                    runner = new BusyTexRunner({
                        busytexBasePath: basePath,
                        preloadDataPackages: [preloadPath],
                        verbose: false
                    });
                    await runner.initialize();
                }
                const postResult = await new PdfLatex(runner).compile({ input: texCode });
                if (postResult.success && postResult.pdf?.length) {
                    await renderPdf(postResult.pdf, containerId);
                } else {
                    document.getElementById(containerId).innerHTML =
                        `<p style="color: red;">Falha ao carregar o PDF salvo.</p>`;
                }
                syncToggleCommentsButton(postCard);
            }
            syncPostOrder();
        } catch (error) {
            console.error("Não foi possível carregar postagens persistidas:", error);
        }
    }

    function requestPostAuthorName() {
        const dialog = document.getElementById('author-dialog');
        const form = document.getElementById('author-form');
        const input = document.getElementById('author-name-input');
        const error = document.getElementById('author-error');

        if (!dialog || !form || !input || !error) {
            return Promise.reject(new Error('O diálogo do autor não está disponível.'));
        }

        input.value = localStorage.getItem('colabedp_last_author') || "";
        input.removeAttribute('aria-invalid');
        error.textContent = "";
        input.oninput = () => {
            if (input.value.trim()) {
                input.removeAttribute('aria-invalid');
                error.textContent = "";
            }
        };

        return new Promise((resolve) => {
            let settled = false;

            const cleanup = () => {
                settled = true;
                form.removeEventListener('submit', handleSubmit);
                dialog.removeEventListener('cancel', handleCancel);
                dialog.removeEventListener('keydown', handleDialogKeydown);
                dialog.removeEventListener('close', handleUnexpectedClose);
            };

            const handleSubmit = (event) => {
                event.preventDefault();
                const authorName = input.value.trim();

                if (!authorName) {
                    input.setAttribute('aria-invalid', 'true');
                    error.textContent = 'Informe o nome do autor para postar.';
                    input.focus();
                    return;
                }

                input.removeAttribute('aria-invalid');
                error.textContent = "";
                cleanup();
                dialog.close();
                resolve(authorName);
            };

            const handleCancel = (event) => {
                event.preventDefault();
            };

            const handleDialogKeydown = (event) => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                }
            };

            const handleUnexpectedClose = () => {
                if (settled) return;
                if (typeof dialog.showModal === 'function') {
                    dialog.showModal();
                } else {
                    dialog.setAttribute('open', '');
                }
                input.focus();
            };

            form.addEventListener('submit', handleSubmit);
            dialog.addEventListener('cancel', handleCancel);
            dialog.addEventListener('keydown', handleDialogKeydown);
            dialog.addEventListener('close', handleUnexpectedClose);

            if (typeof dialog.showModal === 'function') {
                dialog.showModal();
            } else {
                dialog.setAttribute('open', '');
            }

            input.focus();
        });
    }

    function requestMissingTitleConfirmation() {
        const dialog = document.getElementById('title-dialog');
        const form = document.getElementById('title-form');
        const cancelButton = document.getElementById('title-cancel');

        if (!dialog || !form || !cancelButton) {
            return Promise.resolve(false);
        }

        return new Promise((resolve) => {
            const handleSubmit = (event) => {
                event.preventDefault();
                cleanup();
                dialog.close();
                resolve(true);
            };

            const handleCancel = (event) => {
                event.preventDefault();
                cleanup();
                dialog.close();
                resolve(false);
            };

            const handleDialogCancel = (event) => {
                event.preventDefault();
                cleanup();
                dialog.close();
                resolve(false);
            };

            const cleanup = () => {
                form.removeEventListener('submit', handleSubmit);
                cancelButton.removeEventListener('click', handleCancel);
                dialog.removeEventListener('cancel', handleDialogCancel);
            };

            form.addEventListener('submit', handleSubmit);
            cancelButton.addEventListener('click', handleCancel);
            dialog.addEventListener('cancel', handleDialogCancel);

            if (typeof dialog.showModal === 'function') {
                dialog.showModal();
            } else {
                dialog.setAttribute('open', '');
            }
        });
    }

    function requestPostDeletion(postTitle) {
        const dialog = document.getElementById('delete-post-dialog');
        const form = document.getElementById('delete-post-form');
        const cancelButton = document.getElementById('delete-post-cancel');
        const message = document.getElementById('delete-post-message');

        if (!dialog || !form || !cancelButton || !message) {
            return Promise.resolve(false);
        }

        message.textContent =
            `Apagar “${postTitle || 'Documento sem título'}” e seus comentários?`;

        return new Promise((resolve) => {
            const handleSubmit = (event) => {
                event.preventDefault();
                cleanup();
                dialog.close();
                resolve(true);
            };

            const handleCancel = (event) => {
                event.preventDefault();
                cleanup();
                dialog.close();
                resolve(false);
            };

            const handleDialogCancel = (event) => {
                event.preventDefault();
                cleanup();
                dialog.close();
                resolve(false);
            };

            const cleanup = () => {
                form.removeEventListener('submit', handleSubmit);
                cancelButton.removeEventListener('click', handleCancel);
                dialog.removeEventListener('cancel', handleDialogCancel);
            };

            form.addEventListener('submit', handleSubmit);
            cancelButton.addEventListener('click', handleCancel);
            dialog.addEventListener('cancel', handleDialogCancel);

            if (typeof dialog.showModal === 'function') {
                dialog.showModal();
            } else {
                dialog.setAttribute('open', '');
            }
        });
    }

    loadPersistedPosts();

    const liveRegion = document.createElement('div');
    liveRegion.className = 'sr-only';
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
    document.body.appendChild(liveRegion);

    function showPostMoveMessage(postCard) {
        const cards = [...feedContainer.querySelectorAll('.post-card')];
        const position = cards.indexOf(postCard) + 1;
        const title = postCard.querySelector('.post-title')?.textContent?.trim()
            || 'Postagem';
        const visualMessage = `${title} foi movida com sucesso.`;
        const accessibleMessage =
            `${title} foi movida para a posição ${position}.`;

        if (!moveMessageElement) {
            moveMessageElement = document.createElement('div');
            moveMessageElement.className = 'post-move-message';
            moveMessageElement.setAttribute('role', 'status');
            document.body.appendChild(moveMessageElement);
        }

        moveMessageElement.textContent = visualMessage;
        moveMessageElement.classList.add('is-visible');
        liveRegion.textContent = accessibleMessage;

        if (moveMessageTimeout) clearTimeout(moveMessageTimeout);
        moveMessageTimeout = window.setTimeout(() => {
            moveMessageElement?.classList.remove('is-visible');
        }, 4000);
    }

    function syncPostHistoryOrder() {
        const orderedIds = [...feedContainer.querySelectorAll('.post-card')]
            .map(card => card.getAttribute('data-post-id'))
            .filter(id => postHistory.some(post => post.id === id));

        postHistory.sort((a, b) => {
            const indexA = orderedIds.indexOf(a.id);
            const indexB = orderedIds.indexOf(b.id);
            if (indexA === -1) return 1;
            if (indexB === -1) return -1;
            return indexA - indexB;
        });
    }

    function savePostOrder() {
        const orderedIds = [...feedContainer.querySelectorAll('.post-card')]
            .map(card => card.getAttribute('data-post-id'));
        localStorage.setItem('colabedp_feed_order', JSON.stringify(orderedIds));
        apiRequest("/api/posts/order", {
            method: "PUT",
            body: JSON.stringify({ ids: orderedIds })
        }).catch(error => console.error("Não foi possível salvar a ordem:", error));
    }

    function updateMoveUpControls() {
        [...feedContainer.querySelectorAll('.post-card')].forEach((postCard, index) => {
            const moveUpButton = postCard.querySelector('.btn-move-up');
            if (!moveUpButton) return;

            moveUpButton.disabled = index === 0;
            moveUpButton.setAttribute(
                'aria-label',
                index === 0
                    ? 'Primeira postagem'
                    : 'Mover postagem para cima'
            );
            moveUpButton.title = index === 0
                ? 'Já é a primeira postagem'
                : 'Mover para cima';
        });
    }

    function syncPostOrder() {
        syncPostHistoryOrder();
        savePostOrder();
        updateMoveUpControls();
    }

    function scrollPostHeaderToTop(postHeader) {
        if (!postHeader) return;

        if (postHeaderScrollFrame) {
            cancelAnimationFrame(postHeaderScrollFrame);
            postHeaderScrollFrame = null;
        }

        const startScrollTop = window.scrollY;
        const headerRect = postHeader.getBoundingClientRect();
        const scrollMargin = Number.parseFloat(
            getComputedStyle(postHeader).scrollMarginTop
        ) || 16;
        const targetScrollTop = Math.max(
            0,
            startScrollTop + headerRect.top - scrollMargin
        );
        const distance = targetScrollTop - startScrollTop;
        const duration = 260;
        const startedAt = performance.now();

        const animateScroll = (timestamp) => {
            const elapsed = Math.min((timestamp - startedAt) / duration, 1);
            const easedProgress = 1 - Math.pow(1 - elapsed, 3);
            window.scrollTo(0, startScrollTop + distance * easedProgress);

            if (elapsed < 1) {
                postHeaderScrollFrame = requestAnimationFrame(animateScroll);
            } else {
                window.scrollTo(0, targetScrollTop);
                postHeaderScrollFrame = null;
            }
        };

        postHeaderScrollFrame = requestAnimationFrame(animateScroll);
    }

    function isPostHeaderFullyVisible(postHeader) {
        if (!postHeader) return false;

        const rect = postHeader.getBoundingClientRect();
        const margin = 16;

        return rect.top >= margin
            && rect.bottom <= window.innerHeight - margin;
    }

    function syncToggleCommentsButton(postCard) {
        const comments = [...postCard.querySelectorAll('.comment-card')];
        const toggleCommentsButton = postCard.querySelector('.btn-toggle-comments');

        if (!toggleCommentsButton) return;

        if (!comments.length) {
            toggleCommentsButton.style.display = 'none';
            return;
        }

        toggleCommentsButton.style.display = '';
        const allCollapsed = comments.every(commentCard =>
            commentCard.classList.contains('is-collapsed')
        );
        toggleCommentsButton.textContent = allCollapsed
            ? 'Expandir comentários'
            : 'Contrair comentários';
    }

    function cropCanvas(canvas) {
        const ctx = canvas.getContext('2d');
        const width = canvas.width;
        const height = canvas.height;
        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;
        let lastNonWhiteRow = height - 1;
        for (let y = height - 1; y >= 0; y--) {
            let isRowWhite = true;
            for (let x = 0; x < width; x++) {
                const index = (y * width + x) * 4;
                if (data[index] < 245 || data[index + 1] < 245 || data[index + 2] < 245) {
                    isRowWhite = false;
                    break;
                }
            }
            if (!isRowWhite) {
                lastNonWhiteRow = y;
                break;
            }
        }
        const margin = 60; 
        const newHeight = Math.min(height, lastNonWhiteRow + margin);
        const croppedCanvas = document.createElement('canvas');
        croppedCanvas.width = width;
        croppedCanvas.height = newHeight;
        const croppedCtx = croppedCanvas.getContext('2d');
        croppedCtx.drawImage(canvas, 0, 0, width, newHeight, 0, 0, width, newHeight);
        return croppedCanvas;
    }

    async function renderPdf(pdfData, containerId) {
        const blob = new Blob([pdfData], { type: 'application/pdf' });
        const arrayBuffer = await blob.arrayBuffer();
        const pdfContainer = document.getElementById(containerId);
        if (!pdfContainer) return; 

        try {
            const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
            const pdf = await loadingTask.promise;
            pdfContainer.innerHTML = ""; 
            for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
                const page = await pdf.getPage(pageNum);
                const scale = 3.0; 
                const viewport = page.getViewport({ scale: scale });
                const canvas = document.createElement('canvas');
                const context = canvas.getContext('2d');
                canvas.height = viewport.height;
                canvas.width = viewport.width;
                await page.render({ canvasContext: context, viewport: viewport }).promise;
                const finalCanvas = cropCanvas(canvas);
                const pageWrapper = document.createElement('div');
                pageWrapper.className = 'pdf-page-container';
                pageWrapper.appendChild(finalCanvas);
                pdfContainer.appendChild(pageWrapper);
            }
        } catch (pdfError) {
            console.error("Erro ao renderizar PDF visualmente:", pdfError);
            pdfContainer.innerHTML = `<p style="color: red;">Erro ao gerar preview visual do PDF.</p>`;
        }
    }

    function restoreSnapshot(snapshot) {
        postTitleInput.value = snapshot.title;
        latexPreamble.value = snapshot.preamble;
        latexBody.value = snapshot.body;
        latexBibliography.value = snapshot.bib;

        const bibliographyText = snapshot.bib ? snapshot.bib.trim() : "";
        const shouldOpenBibliography = Boolean(
            bibliographyText &&
            (
                typeof snapshot.bibOpen === 'boolean'
                    ? snapshot.bibOpen
                    : true
            )
        );

        document.querySelectorAll('details.editor-group').forEach(details => {
            const wrapper = details.querySelector('.details-wrapper');
            const containsBibliography = details.contains(latexBibliography);

            if (containsBibliography) {
                if (shouldOpenBibliography) {
                    details.setAttribute('open', '');
                    details.classList.add('is-open');
                    wrapper.style.gridTemplateRows = '1fr';
                } else {
                    details.removeAttribute('open');
                    details.classList.remove('is-open');
                    wrapper.style.gridTemplateRows = '0fr';
                }
            } else {
                details.setAttribute('open', '');
                details.classList.add('is-open');
                wrapper.style.gridTemplateRows = '1fr';
            }
        });

        setTimeout(() => {
            autoResize(latexPreamble);
            autoResize(latexBody);
            autoResize(latexBibliography);
        }, 50);
    }

    function closeOptionalEditorGroups() {
        document.querySelectorAll('details.editor-group').forEach(details => {
            const wrapper = details.querySelector('.details-wrapper');
            details.removeAttribute('open');
            details.classList.remove('is-open');
            if (wrapper) wrapper.style.gridTemplateRows = '0fr';
        });
    }

    function resetForNewPost() {
        postTitleInput.value = "";
        latexBody.value = "";

        if (lastSuccessfulNewPost) {
            latexPreamble.value = lastSuccessfulNewPost.preamble;
            latexBibliography.value = lastSuccessfulNewPost.bib;
        }

        closeOptionalEditorGroups();
        autoResize(latexPreamble);
        autoResize(latexBody);
        autoResize(latexBibliography);
        localStorage.removeItem('colabedp_draft');
    }

    function resetEditorCompletely() {
        const canceledPostId = editingPostId;
        postTitleInput.value = "";
        latexBody.value = "";

        if (lastSuccessfulNewPost) {
            latexPreamble.value = lastSuccessfulNewPost.preamble;
            latexBibliography.value = lastSuccessfulNewPost.bib;
        }
        closeOptionalEditorGroups();
        
        autoResize(latexPreamble);
        autoResize(latexBody);
        autoResize(latexBibliography);
        
        localStorage.removeItem('colabedp_draft');
        editingPostId = null;
        btnCompile.innerText = "Compilar Documento";
        btnCancelEdit.style.display = "none";
        editorSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

        if (canceledPostId !== null) {
            requestAnimationFrame(() => {
                const postCard = feedContainer.querySelector(
                    `.post-card[data-post-id="${canceledPostId}"]`
                );
                if (!postCard) return;

                const postHeader = postCard.querySelector('.post-header');
                postHeader?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start',
                    inline: 'nearest'
                });
                postCard.classList.add('is-edit-canceled');
                window.setTimeout(() => {
                    postCard.classList.remove('is-edit-canceled');
                }, 1800);
            });
        }
    }

    // ==========================================
    // 5. AÇÃO DE COMPILAR / ATUALIZAR
    // ==========================================
    btnCompile.addEventListener("click", async () => {
        const rawTitle = postTitleInput.value.trim();
        let postTitle = rawTitle;

        if (!rawTitle) {
            const shouldContinue = await requestMissingTitleConfirmation();
            if (!shouldContinue) {
                postTitleInput.focus();
                return;
            }
            postTitle = "Documento sem título";
        }

        postCompiling = true;

        const isPreambleOpen = latexPreamble.closest('details').classList.contains('is-open');
        const isBibOpen = latexBibliography.closest('details').classList.contains('is-open');

        const preCompileSnapshot = {
            title: postTitle,
            author: "", 
            preamble: latexPreamble.value,
            body: latexBody.value,
            bib: latexBibliography.value,
            bibOpen: isBibOpen
        };

        const preambleToCompile = preCompileSnapshot.preamble;
        const bibToCompile = isBibOpen ? preCompileSnapshot.bib : "";

        // O código completo que vai para o motor LaTeX
        const texCode = `
${preambleToCompile}
\\begin{document}
${preCompileSnapshot.body}
${bibToCompile}
\\end{document}
        `.trim();

        // NOVO: O código que será exibido para o usuário (apenas corpo e bibliografia)
        const displayCode = isBibOpen ? `${preCompileSnapshot.body.trim()}\n\n${bibToCompile.trim()}`: preCompileSnapshot.body.trim();
        const isEditing = editingPostId !== null;
        let loadingCard = null;

        if (!isEditing) {
            loadingCard = document.createElement("div");
            loadingCard.className = "post-card";
            loadingCard.innerHTML = `
                <div class="post-header">
                    <div class="post-title-group">
                        <h3 class="post-title">Compilando: ${postTitle}...</h3>
                    </div>
                </div>
                <div class="loading-post">
                    <div class="busytex-progress-label">Preparando o LaTeX...</div>
                    <div class="busytex-progress" role="progressbar" aria-label="Download dos arquivos do LaTeX" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                        <div class="busytex-progress-fill"></div>
                    </div>
                </div>
            `;
            feedContainer.append(loadingCard);
            loadingCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
            btnCompile.innerText = "Atualizando...";
            const existingCard = document.querySelector(`.post-card[data-post-id="${editingPostId}"]`);
            if(existingCard) {
                existingCard.classList.remove('is-collapsed');
                const toggleBtn = existingCard.querySelector('.btn-toggle-post');
                if (toggleBtn) toggleBtn.textContent = '▲';

                existingCard.querySelector('.post-title').textContent = `Atualizando: ${postTitle}...`;
                existingCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }

        btnCompile.disabled = true;

        let initializeTimeoutId;
        let compileTimeoutId;
        const initializeTimeoutPromise = new Promise((_, reject) => {
            initializeTimeoutId = setTimeout(() => {
                reject(new Error("Timeout: o download e a inicialização do motor do LaTeX excederam o tempo limite."));
            }, 600000);
        });
        const compileTimeoutPromise = new Promise((_, reject) => {
            compileTimeoutId = setTimeout(() => {
                reject(new Error("Timeout: O motor do LaTeX travou."));
            }, 300000);
        });

        try {
            if (!runner) {
                const basePath = new URL('./busytex/', window.location.href).href;
                const preloadPath = new URL('./busytex/texlive-basic.js', window.location.href).href;

                runner = new BusyTexRunner({
                    busytexBasePath: basePath,
                    preloadDataPackages: [preloadPath],
                    verbose: false,
                    initRetries: 5,
                    onDownloadProgress: ({ percent }) => {
                        const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
                        const progress = loadingCard?.querySelector('.busytex-progress');
                        const fill = loadingCard?.querySelector('.busytex-progress-fill');
                        const label = loadingCard?.querySelector('.busytex-progress-label');

                        if (progress) {
                            progress.setAttribute('aria-valuenow', String(safePercent));
                        }
                        if (fill) {
                            fill.style.width = `${safePercent}%`;
                        }
                        if (label) {
                            label.textContent = `Baixando arquivos do LaTeX... ${safePercent}%`;
                        }
                        if (!loadingCard && isEditing) {
                            const existingCard = document.querySelector(`.post-card[data-post-id="${editingPostId}"]`);
                            if (existingCard) {
                                existingCard.querySelector('.post-title').textContent =
                                    `Atualizando: ${postTitle}... ${safePercent}%`;
                            }
                        }
                        btnCompile.innerText = `Baixando LaTeX... ${safePercent}%`;
                    }
                });
                
                await Promise.race([runner.initialize(), initializeTimeoutPromise]);
            }
            clearTimeout(initializeTimeoutId);

            const engine = new PdfLatex(runner);
            const compilePromise = engine.compile({ input: texCode });
            const result = await Promise.race([compilePromise, compileTimeoutPromise]);
            
            clearTimeout(compileTimeoutId);

            const pdfLength = result.pdf?.byteLength ?? result.pdf?.length ?? 0;
            if (result.success && pdfLength > 0) {
                // ================= SUCESSO =================
                
                let authorName = "";
                if (isEditing) {
                    const originalData = postHistory.find(p => p.id === editingPostId);
                    authorName = originalData ? originalData.author : "Autor Desconhecido";
                } else {
                    authorName = await requestPostAuthorName();
                    localStorage.setItem('colabedp_last_author', authorName);
                }

                preCompileSnapshot.author = authorName;
                const dataAtual = formatDateWithoutSeconds();

                if (isEditing) {
                    const existingCard = document.querySelector(`.post-card[data-post-id="${editingPostId}"]`);
                    const containerId = `pdf-render-${editingPostId}`;
                    
                    if (existingCard) {
                        existingCard.querySelector('.post-title').textContent = postTitle;
                        existingCard.querySelector('.post-author').textContent = authorName;
                        existingCard.querySelector('.post-date').textContent = dataAtual;
                        // Atualiza o código fonte exibido usando o displayCode
                        existingCard.querySelector('.latex-source-container code').textContent = displayCode;
                    }

                    const historyIndex = postHistory.findIndex(p => p.id === editingPostId);
                    if (historyIndex > -1) {
                        postHistory[historyIndex] = {
                            ...postHistory[historyIndex],
                            ...preCompileSnapshot
                        };
                    }
                    await apiRequest(`/api/posts/${encodeURIComponent(editingPostId)}`, {
                        method: "PUT",
                        body: JSON.stringify({
                            title: postTitle,
                            preamble: preCompileSnapshot.preamble,
                            body: preCompileSnapshot.body,
                            bib: isBibOpen ? preCompileSnapshot.bib : "",
                            bibOpen: isBibOpen,
                            author: authorName
                        })
                    });

                    await renderPdf(result.pdf, containerId);

                    resetForNewPost();
                    
                    editingPostId = null;
                    btnCompile.innerText = "Compilar Documento";
                    btnCancelEdit.style.display = "none";
                    
                    if (existingCard) {
                        existingCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }

                } else {
                    loadingCard.remove();
                    const persistedPost = await apiRequest("/api/posts", {
                        method: "POST",
                        body: JSON.stringify({
                            title: postTitle,
                            preamble: preCompileSnapshot.preamble,
                            body: preCompileSnapshot.body,
                            bib: isBibOpen ? preCompileSnapshot.bib : "",
                            bibOpen: isBibOpen,
                            author: authorName
                        })
                    });
                    const postId = persistedPost?.id;
                    if (!postId) {
                        throw new Error("O servidor não retornou o identificador da postagem criada.");
                    }
                    const containerId = `pdf-render-${postId}`;

                    postHistory.push({ id: postId, ...preCompileSnapshot, comments: [] });

                    const postCard = document.createElement("div");
                    postCard.className = "post-card";
                    postCard.setAttribute('data-post-id', postId);
                    
                    postCard.innerHTML = `
                        <div class="post-header">
                            <div class="post-title-group">
                                <h3 class="post-title"></h3>
                                <span class="post-author"></span>
                            </div>
                            <div class="post-actions">
                                <span class="post-date">${dataAtual}</span>
                                <button class="btn-move-up" data-id="${postId}" title="Mover para cima" aria-label="Mover postagem para cima">↑</button>
                                <button class="btn-show-code" data-id="${postId}">Mostrar Código LaTeX</button>
                                <button class="btn-edit" data-id="${postId}">Editar</button>
                                <button class="btn-delete-post" data-id="${postId}">Apagar</button>
                                <button class="btn-toggle-post" data-id="${postId}" title="Minimizar">▲</button>
                            </div>
                        </div>
                        <div class="post-collapsible">
                            <div class="post-collapsible-inner">
                                <div class="post-body-paper" id="${containerId}">
                                    <p style="color: var(--text-muted); font-weight: 500;">Renderizando páginas...</p>
                                </div>

                                <div class="latex-source-wrapper">
                                    <div class="latex-source-container" id="source-${postId}">
                                        <pre><code></code></pre>
                                    </div>
                                </div>

                                <div class="code-toggle-container">
                                    <button class="btn-comment" data-id="${postId}">Comentar</button>
                                    <button class="btn-toggle-comments" data-id="${postId}" style="display: none;">Expandir comentários</button>
                                </div>
                                <div class="comment-editor-wrapper">
                                    <div class="comment-editor-inner">
                                        <textarea class="comment-input" placeholder="Digite seu comentário em LaTeX..." spellcheck="false"></textarea>
                                        <button class="btn-post-comment" data-id="${postId}">Postar comentário</button>
                                    </div>
                                </div>
                                <div class="comments-container"></div>
                            </div>
                        </div>
                    `;
                    
                    postCard.querySelector('.post-title').textContent = postTitle;
                    postCard.querySelector('.post-author').textContent = authorName;
                    postCard.setAttribute(
                        'aria-label',
                        `Postagem: ${postTitle}`
                    );
                    // Insere o displayCode (apenas corpo + bibliografia)
                    postCard.querySelector('.latex-source-container code').textContent = displayCode;
                    setupEditorShortcuts(postCard.querySelector('.comment-input'));

                    lastSuccessfulNewPost = {
                        preamble: preCompileSnapshot.preamble,
                        bib: preCompileSnapshot.bib
                    };
                    feedContainer.append(postCard);
                    syncPostOrder();
                    postCard.scrollIntoView({ behavior: 'smooth', block: 'start' });

                    await renderPdf(result.pdf, containerId);
                    
                    postTitleInput.value = "";
                    latexBody.value = "";
                    autoResize(latexBody);
                    closeOptionalEditorGroups();
                    
                    btnCompile.innerText = "Compilar Documento";
                    saveDraftToStorage();
                }

            } else {
                const pdfLength = result.pdf?.byteLength ?? result.pdf?.length ?? 0;
                if (pdfLength === 0) {
                    throw new Error("O LaTeX não produziu um PDF. Verifique se o documento contém conteúdo e se o preâmbulo está correto.");
                }
                throw new Error(result.log || "Erro de sintaxe no LaTeX.");
            }
        } catch (error) {
            // ================= TRATAMENTO DE ERRO =================
            console.error("Erro na compilação:", error);
            clearTimeout(initializeTimeoutId);
            clearTimeout(compileTimeoutId);
            runner = null; 

            let errorMessage = error.message;
            if (error.message === "Timeout: O motor do LaTeX travou.") {
                errorMessage = "O motor do LaTeX travou (loop infinito).";
            }

            if (!isEditing) {
                if (loadingCard) loadingCard.remove();
                alert(`Falha na compilação.\n\nMotivo: ${errorMessage}\n\nO código foi restaurado nos ambientes abaixo.`);
                
                restoreSnapshot(preCompileSnapshot);
                btnCompile.innerText = "Compilar Documento";
                editorSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

            } else {
                const existingCard = document.querySelector(`.post-card[data-post-id="${editingPostId}"]`);
                if (existingCard) {
                    const originalData = postHistory.find(p => p.id === editingPostId);
                    if (originalData) {
                        existingCard.querySelector('.post-title').textContent = originalData.title;
                        existingCard.querySelector('.post-author').textContent = originalData.author;
                    } else {
                        existingCard.querySelector('.post-title').textContent = "Documento Original";
                    }
                }

                alert(`Falha na atualização.\n\nMotivo: ${errorMessage}\n\nA versão anterior no feed foi mantida intacta. O código com erro foi restaurado abaixo para você corrigir.`);
                
                restoreSnapshot(preCompileSnapshot);
                
                btnCompile.innerText = "Atualizar Postagem";
                btnCancelEdit.style.display = "block";
                editorSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        } finally {
            clearTimeout(initializeTimeoutId);
            clearTimeout(compileTimeoutId);
            btnCompile.disabled = false;
            postCompiling = false;
        }
    });

    feedContainer.addEventListener("click", async (e) => {
        if (e.target.classList.contains("btn-move-up")) {
            if (postCompiling) return;

            const postCard = e.target.closest('.post-card');
            const previousCard = postCard?.previousElementSibling;

            if (!postCard || !previousCard?.classList.contains('post-card')) return;

            previousCard.before(postCard);
            syncPostOrder();

            requestAnimationFrame(() => {
                const postHeader = postCard.querySelector('.post-header');

                if (!isPostHeaderFullyVisible(postHeader)) {
                    scrollPostHeaderToTop(postHeader);
                } else if (postHeaderScrollFrame) {
                    cancelAnimationFrame(postHeaderScrollFrame);
                    postHeaderScrollFrame = null;
                }

                showPostMoveMessage(postCard);
                if (!e.target.disabled) e.target.focus();
            });
            return;
        }

        if (e.target.classList.contains("btn-delete-post")) {
            if (postCompiling) return;

            const postCard = e.target.closest('.post-card');
            const postId = e.target.getAttribute("data-id");
            const postData = postHistory.find(post => post.id === postId);
            const postTitle = postCard?.querySelector('.post-title')?.textContent
                || postData?.title
                || 'Documento sem título';

            const confirmed = await requestPostDeletion(postTitle);
            if (!confirmed) return;

            const historyIndex = postHistory.findIndex(post => post.id === postId);
            if (historyIndex > -1) {
                postHistory.splice(historyIndex, 1);
            }

            if (editingPostId === postId) {
                editingPostId = null;
                resetEditorCompletely();
            }

            if (editingComment?.postId === postId) {
                editingComment = null;
            }

            try {
                await apiRequest(`/api/posts/${encodeURIComponent(postId)}`, {
                    method: "DELETE"
                });
            } catch (apiError) {
                alert(`Não foi possível apagar a postagem no servidor.\n\nMotivo: ${apiError.message}`);
                return;
            }
            postCard?.remove();
            syncPostHistoryOrder();
            savePostOrder();
            updateMoveUpControls();

            liveRegion.textContent =
                `Postagem “${postTitle}” apagada com sucesso.`;

            if (!moveMessageElement) {
                moveMessageElement = document.createElement('div');
                moveMessageElement.className = 'post-move-message';
                moveMessageElement.setAttribute('role', 'status');
                document.body.appendChild(moveMessageElement);
            }

            moveMessageElement.textContent =
                `“${postTitle}” foi apagada com sucesso.`;
            moveMessageElement.classList.add('is-visible');
            if (moveMessageTimeout) clearTimeout(moveMessageTimeout);
            moveMessageTimeout = window.setTimeout(() => {
                moveMessageElement?.classList.remove('is-visible');
            }, 4000);
            return;
        }

        if (e.target.classList.contains("btn-edit")) {
            const postId = e.target.getAttribute("data-id");
            const postData = postHistory.find(p => p.id === postId);
            
            if (postData) {
                restoreSnapshot(postData);

                editingPostId = postId;
                btnCompile.innerText = "Atualizar Postagem";
                btnCancelEdit.style.display = "block";

                setTimeout(() => {
                    latexBody.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    latexBody.focus();
                }, 350);
            }
        }

        if (e.target.classList.contains("btn-comment")) {
            const postCard = e.target.closest('.post-card');
            const commentWrapper = postCard.querySelector('.comment-editor-wrapper');
            const commentInput = postCard.querySelector('.comment-input');

            if (commentWrapper.classList.contains('is-open')) {
                commentWrapper.classList.remove('is-open');
                e.target.textContent = "Comentar";
            } else {
                commentWrapper.classList.add('is-open');
                e.target.textContent = "Fechar comentário";
                setTimeout(() => {
                    commentWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    commentInput.focus();
                }, 350);
            }
        }

        if (e.target.classList.contains("btn-toggle-comments")) {
            const postCard = e.target.closest('.post-card');
            const comments = postCard.querySelectorAll('.comment-card');

            if (!comments.length) return;

            const allCollapsed = [...comments].every(commentCard =>
                commentCard.classList.contains('is-collapsed')
            );

            comments.forEach((commentCard) => {
                const codeWrapper = commentCard.querySelector('.comment-code-wrapper');
                const showCodeButton = commentCard.querySelector('.btn-comment-show-code');
                const toggleButton = commentCard.querySelector('.btn-comment-toggle');

                if (allCollapsed) {
                    commentCard.classList.remove('is-collapsed');
                    toggleButton.textContent = '▲';
                } else {
                    commentCard.classList.add('is-collapsed');
                    codeWrapper.classList.remove('is-open');
                    showCodeButton.textContent = 'Mostrar Código LaTeX';
                    toggleButton.textContent = '▼';
                }
            });

            syncToggleCommentsButton(postCard);
        }

        if (e.target.classList.contains("btn-comment-show-code")) {
            const commentCard = e.target.closest('.comment-card');
            const codeWrapper = commentCard.querySelector('.comment-code-wrapper');
            const postCard = commentCard.closest('.post-card');

            if (codeWrapper.classList.contains('is-open')) {
                codeWrapper.classList.remove('is-open');
                e.target.textContent = "Mostrar Código LaTeX";
            } else {
                if (commentCard.classList.contains('is-collapsed')) {
                    commentCard.classList.remove('is-collapsed');
                    commentCard.querySelector('.btn-comment-toggle').textContent = '▲';
                }
                codeWrapper.classList.add('is-open');
                e.target.textContent = "Ocultar Código LaTeX";
                setTimeout(() => {
                    codeWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 350);
            }

            syncToggleCommentsButton(postCard);
        }

        if (e.target.classList.contains("btn-comment-edit")) {
            const postId = e.target.getAttribute("data-post-id");
            const commentId = e.target.getAttribute("data-comment-id");
            const postCard = e.target.closest('.post-card');
            const postData = postHistory.find(p => p.id === postId);
            const comment = postData?.comments?.find(c => c.id === commentId);

            if (!comment) return;

            editingComment = { postId, commentId };
            const commentCard = postCard.querySelector(`.comment-card[data-comment-id="${commentId}"]`);
            if (commentCard) {
                commentCard.classList.remove('is-collapsed');
                const commentToggle = commentCard.querySelector('.btn-comment-toggle');
                if (commentToggle) commentToggle.textContent = '▲';
                syncToggleCommentsButton(postCard);
            }
            const commentWrapper = postCard.querySelector('.comment-editor-wrapper');
            const commentInput = postCard.querySelector('.comment-input');
            const postCommentButton = postCard.querySelector('.btn-post-comment');

            commentWrapper.classList.add('is-open');
            commentInput.value = comment.text;
            postCommentButton.textContent = "Atualizar comentário";
            setTimeout(() => {
                commentWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
                commentInput.focus();
            }, 350);
        }

        if (e.target.classList.contains("btn-comment-toggle")) {
            const commentCard = e.target.closest('.comment-card');
            const isCollapsed = commentCard.classList.toggle('is-collapsed');
            const codeWrapper = commentCard.querySelector('.comment-code-wrapper');
            const showCodeButton = commentCard.querySelector('.btn-comment-show-code');

            if (isCollapsed) {
                codeWrapper.classList.remove('is-open');
                showCodeButton.textContent = "Mostrar Código LaTeX";
                e.target.textContent = "▼";
            } else {
                e.target.textContent = "▲";
            }

            const postCard = commentCard.closest('.post-card');
            syncToggleCommentsButton(postCard);
        }

        if (e.target.classList.contains("btn-post-comment")) {
            if (commentCompiling) return;
            const postId = e.target.getAttribute("data-id");
            const postCard = e.target.closest('.post-card');
            const commentInput = postCard.querySelector('.comment-input');
            const text = commentInput.value.trim();

            if (!text) {
                commentInput.focus();
                return;
            }

            commentCompiling = true;
            e.target.disabled = true;
            e.target.textContent = "Compilando...";

            if (editingComment) {
                const { postId: editingPostId, commentId } = editingComment;
                const postData = postHistory.find(p => p.id === editingPostId);
                const comment = postData?.comments?.find(c => c.id === commentId);

                if (comment) {
                    comment.text = text;
                    comment.date = formatDateWithoutSeconds();
                }
                apiRequest(`/api/posts/${encodeURIComponent(editingPostId)}/comments/${encodeURIComponent(commentId)}`, {
                    method: "PUT",
                    body: JSON.stringify({ text })
                }).catch(apiError =>
                    console.error("Não foi possível atualizar o comentário no banco:", apiError)
                );

                const commentCard = postCard.querySelector(`.comment-card[data-comment-id="${commentId}"]`);
                if (commentCard) {
                    commentCard.classList.remove('is-collapsed');
                    const commentToggle = commentCard.querySelector('.btn-comment-toggle');
                    if (commentToggle) commentToggle.textContent = '▲';
                    commentCard.querySelector('.comment-author-date span').textContent = comment?.date || "";
                    commentCard.querySelector('.comment-code-container code').textContent = text;
                    const commentPdfId = `comment-pdf-${editingPostId}-${commentId}`;
                    const commentPdf = commentCard.querySelector('.comment-pdf');
                    commentPdf.innerHTML = '<p class="comment-loading">Atualizando comentário...</p>';

                    try {
                        if (!runner) {
                            const basePath = window.location.origin + '/busytex/';
                            const preloadPath = window.location.origin + '/busytex/texlive-basic.js';
                            runner = new BusyTexRunner({
                                busytexBasePath: basePath,
                                preloadDataPackages: [preloadPath],
                                verbose: false,
                                initRetries: 5,
                                onDownloadProgress: ({ percent }) => {
                                    const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
                                    const loading = commentPdf.querySelector('.comment-loading');
                                    if (loading) {
                                        loading.textContent = `Baixando arquivos do LaTeX... ${safePercent}%`;
                                    }
                                }
                            });
                            await runner.initialize();
                        }

                        const commentPreamble = postData ? postData.preamble : "\\documentclass{article}";
                        const commentTex = `${commentPreamble}\n\\begin{document}\n${text}\n\\end{document}`.trim();
                        const engine = new PdfLatex(runner);
                        const result = await engine.compile({ input: commentTex });

                        if (result.success && result.pdf) {
                            await renderPdf(result.pdf, commentPdfId);
                            commentCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        } else {
                            throw new Error(result.log || "Erro de sintaxe no comentário LaTeX.");
                        }
                    } catch (commentError) {
                        commentPdf.innerHTML =
                            `<p class="comment-error">Falha ao compilar: ${commentError.message}</p>`;
                    }
                }

                commentInput.value = "";
                commentInput.style.height = 'auto';
                postCard.querySelector('.comment-editor-wrapper').classList.remove('is-open');
                postCard.querySelector('.btn-post-comment').textContent = "Postar comentário";
                editingComment = null;
                if (commentCard) {
                    commentCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
                syncToggleCommentsButton(postCard);
                commentCompiling = false;
                e.target.disabled = false;
                e.target.textContent = "Postar comentário";
                return;
            }

            const authorName = prompt("Quem está postando este comentário?", localStorage.getItem('colabedp_last_author') || "");
            const commentAuthor = authorName && authorName.trim() ? authorName.trim() : "Autor Desconhecido";
            localStorage.setItem('colabedp_last_author', commentAuthor);

            const postData = postHistory.find(p => p.id === postId);
            const commentDate = formatDateWithoutSeconds();
            let commentId = typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
            if (postData) {
                postData.comments = postData.comments || [];
                postData.comments.push({
                    id: commentId,
                    author: commentAuthor,
                    text,
                    date: commentDate
                });
            }

            const commentsContainer = postCard.querySelector('.comments-container');
            const commentCard = document.createElement('article');
            commentCard.className = 'comment-card';
            commentCard.setAttribute('data-comment-id', commentId);
            let commentPdfId = `comment-pdf-${postId}-${commentId}`;
            commentCard.innerHTML = `
                <div class="comment-meta">
                    <div class="comment-author-date">
                        <strong></strong>
                        <span></span>
                    </div>
                    <div class="comment-actions">
                        <button class="btn-comment-show-code" data-comment-id="${commentId}">Mostrar Código LaTeX</button>
                        <button class="btn-comment-edit" data-post-id="${postId}" data-comment-id="${commentId}">Editar</button>
                        <button class="btn-comment-toggle" data-comment-id="${commentId}" title="Minimizar">▲</button>
                    </div>
                </div>
                <div class="comment-collapsible">
                    <div class="comment-collapsible-inner">
                        <div class="comment-pdf" id="${commentPdfId}">
                            <p class="comment-loading">Compilando comentário...</p>
                        </div>
                        <div class="comment-code-wrapper">
                            <div class="comment-code-container">
                                <pre><code></code></pre>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            commentCard.querySelector('strong').textContent = commentAuthor;
            commentCard.querySelector('.comment-author-date span').textContent = commentDate;
            commentCard.querySelector('.comment-code-container code').textContent = text;
            commentsContainer.append(commentCard);
            const commentPdf = commentCard.querySelector('.comment-pdf');
            syncToggleCommentsButton(postCard);

            try {
                const persistedComment = await apiRequest(`/api/posts/${encodeURIComponent(postId)}/comments`, {
                    method: "POST",
                    body: JSON.stringify({ text, author: commentAuthor })
                });
                if (persistedComment?.id) {
                    const localComment = postData?.comments?.find(comment => comment.id === commentId);
                    if (localComment) localComment.id = persistedComment.id;
                    commentId = persistedComment.id;
                    commentCard.setAttribute("data-comment-id", commentId);
                    commentCard.querySelectorAll("[data-comment-id]").forEach(element => {
                        element.setAttribute("data-comment-id", commentId);
                    });
                    commentCard.querySelector(".comment-pdf")?.setAttribute(
                        "id",
                        `comment-pdf-${postId}-${commentId}`
                    );
                    commentPdfId = `comment-pdf-${postId}-${commentId}`;
                }
            } catch (apiError) {
                commentCard.querySelector('.comment-pdf').innerHTML =
                    `<p class="comment-error">Comentário criado localmente, mas não pôde ser salvo no servidor: ${apiError.message}</p>`;
            }

            commentInput.value = "";
            commentInput.style.height = 'auto';
            postCard.querySelector('.comment-editor-wrapper').classList.remove('is-open');
            postCard.querySelector('.btn-comment').textContent = "Comentar";

            try {
                if (!runner) {
                    const basePath = window.location.origin + '/busytex/';
                    const preloadPath = window.location.origin + '/busytex/texlive-basic.js';
                    runner = new BusyTexRunner({
                        busytexBasePath: basePath,
                        preloadDataPackages: [preloadPath],
                        verbose: false,
                        initRetries: 5,
                        onDownloadProgress: ({ percent }) => {
                            const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
                            const loading = commentPdf.querySelector('.comment-loading');
                            if (loading) {
                                loading.textContent = `Baixando arquivos do LaTeX... ${safePercent}%`;
                            }
                        }
                    });
                    await runner.initialize();
                }

                const commentPreamble = postData ? postData.preamble : "\\documentclass{article}";
                const commentTex = `
${commentPreamble}
\\begin{document}
${text}
\\end{document}
                `.trim();
                const engine = new PdfLatex(runner);
                const result = await engine.compile({ input: commentTex });

                if (result.success && result.pdf) {
                    await renderPdf(result.pdf, commentPdfId);
                    commentCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                } else {
                    throw new Error(result.log || "Erro de sintaxe no comentário LaTeX.");
                }
            } catch (commentError) {
                console.error("Erro ao compilar comentário:", commentError);
                document.getElementById(commentPdfId).innerHTML =
                    `<p class="comment-error">Falha ao compilar: ${commentError.message}</p>`;
            }

            commentCompiling = false;
            e.target.disabled = false;
            e.target.textContent = "Postar comentário";
        }

        if (e.target.classList.contains("btn-show-code")) {
            const postCard = e.target.closest('.post-card');
            const sourceContainer = postCard?.querySelector('.latex-source-container');
            const sourceWrapper = sourceContainer?.closest('.latex-source-wrapper');

            if (!sourceWrapper) return;

            if (sourceWrapper.classList.contains('is-open')) {
                sourceWrapper.classList.remove('is-open');
                e.target.textContent = "Mostrar Código LaTeX";
            } else {
                if (postCard.classList.contains('is-collapsed')) {
                    postCard.classList.remove('is-collapsed');
                    postCard.querySelector('.btn-toggle-post').textContent = '▲';
                }
                sourceWrapper.classList.add('is-open');
                e.target.textContent = "Ocultar Código LaTeX";
                setTimeout(() => {
                    sourceWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 350);
            }
        }

        if (e.target.classList.contains("btn-toggle-post")) {
            const postCard = e.target.closest('.post-card');
            const isCollapsed = postCard.classList.toggle('is-collapsed');
            
            if (isCollapsed) {
                const showCodeButton = postCard.querySelector('.btn-show-code');
                const sourceWrapper = postCard.querySelector('.latex-source-wrapper');
                const commentButton = postCard.querySelector('.btn-comment');
                const commentWrapper = postCard.querySelector('.comment-editor-wrapper');
                const toggleCommentsButton = postCard.querySelector('.btn-toggle-comments');

                sourceWrapper.classList.remove('is-open');
                showCodeButton.textContent = 'Mostrar Código LaTeX';
                commentWrapper.classList.remove('is-open');
                commentButton.textContent = 'Comentar';
                postCard.querySelectorAll('.comment-card').forEach((commentCard) => {
                    commentCard.classList.add('is-collapsed');
                    const codeWrapper = commentCard.querySelector('.comment-code-wrapper');
                    const showCodeButton = commentCard.querySelector('.btn-comment-show-code');
                    const toggleButton = commentCard.querySelector('.btn-comment-toggle');
                    codeWrapper.classList.remove('is-open');
                    showCodeButton.textContent = 'Mostrar Código LaTeX';
                    toggleButton.textContent = '▼';
                });
                syncToggleCommentsButton(postCard);
                e.target.textContent = '▼'; 
            } else {
                e.target.textContent = '▲'; 
            }
        }
    });

    // ==========================================
    // 7. AÇÃO DE CANCELAR EDIÇÃO
    // ==========================================
    btnCancelEdit.addEventListener("click", () => {
        resetEditorCompletely();
    });
});
