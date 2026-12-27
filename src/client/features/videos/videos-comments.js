// ==================== Videolar: yorumlar ====================
// İzleme sayfasında ve Shorts'ta YouTube yorumları (`video_yorumlari`, yalnız okunur) ile site kullanıcılarının
// yorumları birlikte gösterilir. Yorum yazmak için giriş gerekmez: kişi takma ad seçer, sunucu ona bir yazar
// kimliği ve gizli anahtar verir (`ns.store.commentAuthor()`); beğeni/beğenmeme tepkileri de bu kimlikle
// sunucuda tutulur. Kişi yalnız kendi yorumunu silebilir.
//
// Tek bileşen (`CommentsPanel`) üç yerde kullanılır:
//   - 'inline': izleme sayfasında videonun altında (>768px); ≤768px'de yerine kompakt kart görünür,
//   - 'sheet' : gövdeye eklenen alt sayfa (telefonda izleme sayfası ve ≤1023px Shorts),
//   - 'side'  : masaüstü Shorts'ta videonun sağındaki panel.
// Aynı videonun verisi bileşenler arasında paylaşılır; bir yerde yapılan değişiklik hepsine yansır.

(function () {
    const ns = window.RoTaKipVideos;
    const DATA_MAX_AGE_MS = 60 * 1000;
    const MAX_TEXT_LENGTH = 1000;
    // Hesap isteyen yorum işlemleri: girişsizse kapı bu açıklamayla açılır (ns.signedInFor).
    const ACCOUNT_ACTIONS = Object.freeze({
        reply: 'Yorum yazmak',
        like: 'Yorumları beğenmek',
        dislike: 'Yorumları beğenmek',
        'report-menu': 'Yorumları bildirmek'
    });
    const REPORT_REASONS = [
        ['spam', 'Spam veya yanıltıcı'],
        ['taciz', 'Nefret söylemi veya taciz'],
        ['uygunsuz', 'Uygunsuz içerik'],
        ['diger', 'Diğer']
    ];
    const SKELETON_ROWS = 4;
    // İzleme sayfasında (satır içi) önce birkaç yorum gösterilir; aşağı inildikçe gri yer tutucular belirir ve
    // yorumlar INLINE_BATCH_SIZE'şar artarak gelir ("Tüm yorumları göster" düğmesi yoktur).
    const INLINE_PREVIEW_COUNT = 8;
    const INLINE_BATCH_SIZE = 10;
    const INLINE_BATCH_DELAY = 350;
    const SHORTS_SIDE_QUERY = '(min-width: 1024px)';
    const WATCH_INLINE_QUERY = '(min-width: 769px)';

    const SORTS = {
        top: { label: 'En popüler', hint: 'Öne çıkan yorumları göster' },
        new: { label: 'En yeni', hint: 'Son yorumları göster' }
    };

    // ---------- Paylaşılan veri ----------

    // videoId → { count, disabled, comments, loadedAt }
    const dataByVideo = new Map();
    const requests = new Map();
    const panels = new Set();

    function loadData(videoId, { force = false } = {}) {
        const cached = dataByVideo.get(videoId);
        if (!force && cached && Date.now() - cached.loadedAt < DATA_MAX_AGE_MS) return Promise.resolve(cached);
        if (requests.has(videoId)) return requests.get(videoId);
        const request = ns.api.comments(videoId).then(body => {
            const data = {
                count: Number(body.count) || 0,
                disabled: body.disabled === true,
                comments: Array.isArray(body.comments) ? body.comments : [],
                loadedAt: Date.now()
            };
            dataByVideo.set(videoId, data);
            if (dataByVideo.size > 30) dataByVideo.delete(dataByVideo.keys().next().value);
            return data;
        }).finally(() => requests.delete(videoId));
        requests.set(videoId, request);
        return request;
    }

    // Veri değişince (yeni yorum, silme, tepki) o videoyu gösteren her yer yeniden çizilir.
    function notify(videoId) {
        panels.forEach(panel => {
            if (panel.videoId === videoId) panel.renderData();
        });
        controller.syncCounts(videoId);
    }

    // Yazma kutusunda hem masaüstü "Yorum yap" hem telefondaki gönder düğmesi birlikte açılıp kapanır.
    function setSubmitDisabled(form, disabled) {
        form.querySelectorAll('.videos-compose-submit, .videos-compose-send').forEach(button => {
            button.disabled = disabled;
        });
    }

    function myAuthorId() {
        return ns.store.commentAuthor()?.id || null;
    }

    function findComment(data, commentId) {
        for (const comment of data?.comments || []) {
            if (comment.id === commentId) return { comment, parent: null };
            const reply = comment.replies.find(item => item.id === commentId);
            if (reply) return { comment: reply, parent: comment };
        }
        return null;
    }

    // "En popüler": önce kişinin kendi yorumları (en yeni önce), sonra YouTube sırası, sonra diğer site
    // yorumları (en yeni önce). "En yeni": hepsi tarihe göre.
    function sortComments(comments, sort) {
        const time = comment => Date.parse(comment.publishedAt) || 0;
        const newest = (left, right) => time(right) - time(left);
        if (sort === 'new') return [...comments].sort(newest);
        const me = myAuthorId();
        const mine = comments.filter(comment => me && comment.authorId === me).sort(newest);
        const youtube = comments.filter(comment => comment.source === 'youtube')
            .sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
        const others = comments.filter(comment => comment.source === 'site' && !(me && comment.authorId === me)).sort(newest);
        return [...mine, ...youtube, ...others];
    }

    function formatCount(count) {
        return ns.formatViewsCompact(Math.max(0, Number(count) || 0));
    }

    // ---------- Parçalar ----------

    // Metin kaçışlanır; baştaki "@ad" (yanıt verilen kişi) mavi gösterilir. Satır sonları CSS ile korunur.
    function textHtml(comment) {
        const text = ns.escape(comment.text);
        const prefix = comment.replyTo ? `<span class="videos-comment-mention">${ns.escape(comment.replyTo.startsWith('@') ? comment.replyTo : `@${comment.replyTo}`)}</span> ` : '';
        return prefix + text.replace(/^(@[\p{L}\p{N}._-]+)/u, '<span class="videos-comment-mention">$1</span>');
    }

    function avatarFor(comment, className = 'videos-avatar-sm') {
        return ns.personAvatarHtml({
            seed: comment.authorId || comment.authorName,
            name: comment.authorName.replace(/^@/, ''),
            image: comment.authorImage,
            className
        });
    }

    // Yüksekliği `from` → `to` px arasında geçirir (CSS `.is-animating` geçişi); hareket azaltılmışsa anında biter.
    function animateHeight(element, from, to, done = null) {
        if (!element || Math.abs(to - from) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            done?.();
            return;
        }
        element.classList.add('is-animating');
        element.style.height = `${from}px`;
        element.getBoundingClientRect();
        element.style.height = `${to}px`;
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            element.classList.remove('is-animating');
            element.style.height = '';
            done?.();
        };
        element.addEventListener('transitionend', event => {
            if (event.target === element) finish();
        });
        window.setTimeout(finish, 360);
    }

    function foldText(text) {
        return String(text).toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
    }

    // Emoji seçicinin kaydırılan alanı: sorgu boşsa kategori başlıklı bölümler, doluysa eşleşenler.
    function emojiSectionsHtml(query) {
        const categories = ns.emojiCategories || [];
        const button = ([emoji]) => `<button type="button" data-comment-action="emoji" data-emoji="${emoji}" aria-label="${emoji}">${emoji}</button>`;
        const term = foldText(query.trim());
        if (!term) {
            return categories.map((category, index) => `<section data-emoji-section="${index}"><div class="videos-emoji-title">${ns.escape(category.title)}</div><div class="videos-emoji-grid">${category.items.map(button).join('')}</div></section>`).join('');
        }
        const found = categories.flatMap(category => category.items).filter(([emoji, words]) => emoji === term || foldText(words).includes(term));
        return found.length
            ? `<section data-emoji-section="0"><div class="videos-emoji-title">SONUÇLAR</div><div class="videos-emoji-grid">${found.map(button).join('')}</div></section>`
            : '<p class="videos-emoji-empty">Emoji bulunamadı</p>';
    }

    function skeletonHtml(rows = SKELETON_ROWS) {
        const row = `<div class="videos-comment-skeleton" aria-hidden="true">
            <span class="videos-comment-skeleton-avatar"></span>
            <span class="videos-comment-skeleton-lines"><span></span><span></span><span></span><span class="is-short"></span></span>
        </div>`;
        return `<div class="videos-comments-loading" role="status" aria-label="Yorumlar yükleniyor">${row.repeat(rows)}</div>`;
    }

    function actionRowHtml(comment, topId) {
        const liked = comment.myReaction === 1;
        const disliked = comment.myReaction === -1;
        const likes = comment.likes > 0 ? formatCount(comment.likes) : '';
        return `<div class="videos-comment-actions">
            <button type="button" class="videos-comment-react${liked ? ' is-active' : ''}" data-comment-action="like" data-comment-id="${ns.escape(comment.id)}" aria-pressed="${liked}" aria-label="Beğen"><i class="${liked ? 'fa-solid' : 'fa-regular'} fa-thumbs-up" aria-hidden="true"></i><span>${likes}</span></button>
            <button type="button" class="videos-comment-react${disliked ? ' is-active' : ''}" data-comment-action="dislike" data-comment-id="${ns.escape(comment.id)}" aria-pressed="${disliked}" aria-label="Beğenme"><i class="${disliked ? 'fa-solid' : 'fa-regular'} fa-thumbs-down" aria-hidden="true"></i></button>
            <button type="button" class="videos-comment-reply-button" data-comment-action="reply" data-comment-id="${ns.escape(comment.id)}" data-thread-id="${ns.escape(topId)}" aria-label="Yanıtla" title="Yanıtla"><i class="fa-regular fa-message" aria-hidden="true"></i><span>Yanıtla</span></button>
        </div>`;
    }

    // ---------- Bileşen ----------

    class CommentsPanel {
        constructor(root, mode, { onClose = null, onRendered = null } = {}) {
            this.root = root;
            this.mode = mode;
            this.onClose = onClose;
            this.onRendered = onRendered;
            this.videoId = '';
            this.meta = null;
            this.data = null;
            this.state = 'idle';
            this.sort = 'top';
            this.sequence = 0;
            this.expandedThreads = new Set();
            this.expandedTexts = new Set();
            // Açık yanıt kutusu: { threadId, value }.
            this.replying = null;
            this.editing = null;
            this.shownCount = INLINE_PREVIEW_COUNT;
            this.popup = null;
            this.busy = false;
            this.build();
            panels.add(this);
        }

        build() {
            const closable = this.mode !== 'inline';
            const inline = !closable;
            this.root.innerHTML = `<div class="videos-comments" data-mode="${this.mode}"${closable ? ' role="dialog" aria-modal="false"' : ' role="region"'} aria-label="Yorumlar">
                <header class="videos-comments-head">
                    <h2 class="videos-comments-title">${inline ? '' : 'Yorumlar '}<span class="videos-comments-count"></span></h2>
                    <button type="button" class="videos-comments-icon" data-comment-action="sort-menu" aria-haspopup="menu" aria-label="Yorumları sırala"><i class="fa-solid ${this.mode === 'sheet' ? 'fa-sliders' : 'fa-arrow-down-wide-short'}" aria-hidden="true"></i>${inline ? '<span class="videos-comments-sort-label">Sıralama ölçütü:</span>' : ''}</button>
                    ${closable ? '<button type="button" class="videos-comments-icon" data-comment-action="close" aria-label="Yorumları kapat"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' : ''}
                </header>
                <div class="videos-comments-body"><div class="videos-comments-list"></div></div>
                <div class="videos-comments-compose-slot"></div>
            </div>`;
            this.element = this.root.firstElementChild;
            this.countElement = this.element.querySelector('.videos-comments-count');
            this.body = this.element.querySelector('.videos-comments-body');
            this.list = this.element.querySelector('.videos-comments-list');
            this.composeSlot = this.element.querySelector('.videos-comments-compose-slot');
            this.element.addEventListener('click', event => this.onClick(event));
            this.element.addEventListener('input', event => this.onInput(event));
            this.element.addEventListener('submit', event => this.onSubmit(event));
            this.element.addEventListener('focusin', event => this.onFocusIn(event));
            this.element.addEventListener('keydown', event => this.onKeydown(event));
            this.body.addEventListener('scroll', () => this.closePopup(), { passive: true });
        }

        // Bileşen başka bir videoya geçer; aynı video yeniden açılırsa veri (taze ise) yeniden istenmez.
        setVideo(videoId, meta = null) {
            if (!ns.isVideoId(videoId)) return;
            const changed = videoId !== this.videoId;
            this.meta = meta || this.meta;
            if (changed) {
                this.videoId = videoId;
                this.meta = meta;
                this.data = null;
                this.expandedThreads.clear();
                this.expandedTexts.clear();
                this.replying = null;
                this.editing = null;
                this.shownCount = INLINE_PREVIEW_COUNT;
                this.closePopup();
                this.body.scrollTop = 0;
                this.renderCompose('');
            }
            this.load();
        }

        async load({ force = false } = {}) {
            const videoId = this.videoId;
            const sequence = ++this.sequence;
            const cached = dataByVideo.get(videoId);
            if (cached && !force) {
                this.data = cached;
                this.state = 'ready';
                this.renderData();
                if (Date.now() - cached.loadedAt < DATA_MAX_AGE_MS) return;
            } else {
                this.state = 'loading';
                this.renderData();
            }
            try {
                const data = await loadData(videoId, { force: true });
                if (sequence !== this.sequence || videoId !== this.videoId) return;
                this.data = data;
                this.state = 'ready';
                notify(videoId);
            } catch (error) {
                if (sequence !== this.sequence || videoId !== this.videoId) return;
                console.warn('Yorumlar yüklenemedi:', error);
                if (!this.data) {
                    this.state = error.status === 404 ? 'missing' : 'error';
                    this.renderData();
                }
            }
        }

        // ---------- Çizim ----------

        renderData() {
            // Yanıt yazılırken liste yeniden çizilirse (ör. başka bir yorumda beğeni) odak kutuda kalır.
            if (this.replying && document.activeElement?.closest?.('.videos-compose.is-reply') && this.list.contains(document.activeElement)) {
                this.replying.focus = true;
            }
            if (this.editing && document.activeElement?.closest?.('.videos-compose.is-edit') && this.list.contains(document.activeElement)) {
                this.editing.focus = true;
            }
            const data = this.videoId ? dataByVideo.get(this.videoId) || this.data : null;
            if (data) {
                this.data = data;
                this.state = 'ready';
            }
            const count = data ? data.count : this.meta?.comments;
            // Satır içi başlık "2.863 Yorum" (tam sayı), diğerleri "Yorumlar 2,9 B" biçimindedir.
            if (this.mode === 'inline') this.countElement.textContent = count > 0 ? `${count.toLocaleString('tr-TR')} Yorum` : 'Yorumlar';
            else this.countElement.textContent = count > 0 ? formatCount(count) : '';
            this.element.querySelector('[data-comment-action="sort-menu"]').hidden = !data || !data.comments.length;
            this.element.classList.toggle('is-disabled', Boolean(data?.disabled || (!data && this.meta?.commentsDisabled)));

            const pending = this.state === 'loading' || this.state === 'idle';
            if (!pending && this.list.querySelector(':scope > .videos-comments-loading')) ns.markRevealing(this.list);
            if (pending) {
                this.list.innerHTML = skeletonHtml();
            } else if (this.state === 'error') {
                this.list.innerHTML = '<div class="videos-comments-empty"><p>Yorumlar yüklenemedi.</p><button type="button" class="videos-pill" data-comment-action="retry">Tekrar dene</button></div>';
            } else if (this.state === 'missing') {
                this.list.innerHTML = '<div class="videos-comments-empty"><p>Bu videonun yorumları bulunamadı.</p></div>';
            } else if (data.disabled) {
                this.list.innerHTML = '<div class="videos-comments-empty"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i><p>Bu videoda yorumlar kapalı.</p></div>';
            } else if (!data.comments.length) {
                this.list.innerHTML = '<div class="videos-comments-empty"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i><p>Henüz yorum yok. İlk yorumu siz yazın.</p></div>';
            } else {
                const sorted = sortComments(data.comments, this.sort);
                const limited = this.mode === 'inline' && sorted.length > this.shownCount && 'IntersectionObserver' in window;
                const visible = limited ? sorted.slice(0, this.shownCount) : sorted;
                this.list.innerHTML = visible.map(comment => this.threadHtml(comment)).join('')
                    + (limited ? `<div class="videos-comments-more" data-comments-more>${skeletonHtml(2)}</div>` : '');
            }
            this.observeMore();
            this.composeSlot.hidden = Boolean(data?.disabled) || this.state === 'missing';
            this.restoreReplyFocus();
            this.measureTexts();
            this.onRendered?.(this);
        }

        // Listenin sonundaki yer tutucu ekrana yaklaşınca bir sonraki yorum grubu gelir.
        observeMore() {
            this.moreObserver?.disconnect();
            clearTimeout(this.moreTimer);
            const sentinel = this.list.querySelector('[data-comments-more]');
            if (!sentinel) return;
            this.moreObserver ||= new IntersectionObserver(entries => {
                if (!entries.some(entry => entry.isIntersecting) || this.moreTimer) return;
                this.moreTimer = setTimeout(() => {
                    this.moreTimer = 0;
                    if (this.mode !== 'inline' || !this.list.querySelector('[data-comments-more]')) return;
                    this.shownCount += INLINE_BATCH_SIZE;
                    this.renderData();
                }, INLINE_BATCH_DELAY);
            }, { rootMargin: '0px 0px 300px 0px' });
            this.moreObserver.observe(sentinel);
        }

        threadHtml(comment) {
            const replies = comment.replies || [];
            const open = this.expandedThreads.has(comment.id);
            const replyCount = Math.max(comment.replyCount || 0, replies.length);
            let repliesHtml = '';
            if (replyCount > 0) {
                // Yanıtlar kapalıyken "N yanıt", açıkken yanıtların altında "Yanıtları gizle" (ve eldekilerden
                // fazlası varsa "Daha fazla yanıt göster", YouTube'da açılır) görünür.
                // Kanal sahibi yanıt verdiyse (YouTube'daki gibi) kapalı düğmede onun küçük avatarı görünür.
                const owner = !open && replies.find(reply => reply.isChannelOwner);
                const toggle = `<button type="button" class="videos-comment-thread-toggle${open ? ' is-open' : ''}" data-comment-action="toggle-replies" data-comment-id="${ns.escape(comment.id)}" aria-expanded="${open}">
                    ${owner ? avatarFor(owner, 'videos-avatar-xs') : ''}<span>${owner ? '• ' : ''}${open ? 'Yanıtları gizle' : `${formatCount(replyCount)} yanıt`}</span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                </button>`;
                const more = open && comment.moreOnYoutube
                    ? `<a class="videos-comment-thread-toggle is-more" href="${ns.escape(this.youtubeCommentUrl(comment.id))}" target="_blank" rel="noopener noreferrer" title="YouTube'da aç"><span>Daha fazla yanıt göster</span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></a>`
                    : '';
                if (open) repliesHtml = `<div class="videos-comment-replies">${replies.map(reply => this.commentHtml(reply, comment.id, true)).join('')}</div>`;
                repliesHtml += `<div class="videos-comment-thread-foot">${more}${toggle}</div>`;
            }
            const replyBox = this.replying?.threadId === comment.id ? this.composeHtml({ kind: 'reply', threadId: comment.id, value: this.replying.value }) : '';
            return `<div class="videos-comment-thread${replyCount > 0 ? ' has-replies' : ''}" data-thread-id="${ns.escape(comment.id)}">
                ${this.commentHtml(comment, comment.id, false, replyBox)}
                ${repliesHtml ? `<div class="videos-comment-thread-body">${repliesHtml}</div>` : ''}
            </div>`;
        }

        commentHtml(comment, topId, isReply, extra = '') {
            const mine = Boolean(comment.authorId) && comment.authorId === myAuthorId();
            const date = ns.formatRelativeDate(comment.publishedAt);
            const textExpanded = this.expandedTexts.has(comment.id);
            const author = ns.escape(comment.authorName);
            const editing = this.editing?.id === comment.id;
            return `<article class="videos-comment${isReply ? ' is-reply' : ''}${mine ? ' is-mine' : ''}" data-comment-id="${ns.escape(comment.id)}">
                ${avatarFor(comment, isReply ? 'videos-avatar-xs' : 'videos-avatar-sm')}
                <div class="videos-comment-main">
                    <div class="videos-comment-head">
                        <span class="videos-comment-author${comment.isChannelOwner ? ' is-owner' : ''}">${author}</span>
                        ${date ? `<span class="videos-comment-dot" aria-hidden="true">•</span><span class="videos-comment-date">${ns.escape(date)}${comment.edited ? ' (düzenlendi)' : ''}</span>` : ''}
                    </div>
                    ${editing ? this.editHtml(comment) : `<p class="videos-comment-text${textExpanded ? ' is-expanded' : ''}">${textHtml(comment)}</p>
                    <button type="button" class="videos-comment-more" data-comment-action="expand-text" data-comment-id="${ns.escape(comment.id)}" hidden>Devamını oku</button>
                    ${actionRowHtml(comment, topId)}`}
                    ${extra}
                </div>
                ${!editing ? `<button type="button" class="videos-comments-icon videos-comment-menu-button" data-comment-action="comment-menu" data-comment-id="${ns.escape(comment.id)}" aria-haspopup="menu" aria-label="Yorum seçenekleri"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>` : ''}
            </article>`;
        }

        // Kendi yorumunu düzenleme kutusu (yazma kutusuyla aynı biçim; avatarsız).
        editHtml(comment) {
            return `<form class="videos-compose is-edit is-open" data-compose="edit" data-comment-id="${ns.escape(comment.id)}" novalidate>
                <div class="videos-compose-main">
                    <textarea name="text" rows="1" maxlength="${MAX_TEXT_LENGTH}" aria-label="Yorumu düzenle">${ns.escape(this.editing.value)}</textarea>
                    <div class="videos-compose-footer">
                        <button type="button" class="videos-comments-icon videos-compose-emoji" data-comment-action="emoji-menu" data-comment-id="emoji-edit" aria-haspopup="menu" aria-label="Emoji ekle"><i class="fa-regular fa-face-smile" aria-hidden="true"></i></button>
                        <span class="videos-compose-buttons">
                            <button type="button" class="videos-compose-cancel" data-comment-action="compose-cancel">İptal</button>
                            <button type="submit" class="videos-compose-submit"${this.editing.value.trim() ? '' : ' disabled'}>Kaydet</button>
                        </span>
                    </div>
                </div>
            </form>`;
        }

        threadElement(commentId) {
            return [...this.list.querySelectorAll('.videos-comment-thread')].find(item => item.dataset.threadId === commentId) || null;
        }

        // Yanıtlar açılırken/kapanırken yükseklik bir kerede değil kademeli değişir (sayfa sıçramaz).
        toggleReplies(commentId) {
            if (this.animatingThreads?.has(commentId)) return;
            const bodyOf = () => this.threadElement(commentId)?.querySelector('.videos-comment-thread-body');
            const before = bodyOf();
            const from = before?.offsetHeight || 0;
            if (!this.expandedThreads.has(commentId)) {
                // Açılış: yeni içerik çizilir, gövde eski yükseklikten yenisine kayar.
                this.expandedThreads.add(commentId);
                this.renderData();
                const body = bodyOf();
                animateHeight(body, from, body?.scrollHeight || 0);
                return;
            }
            // Kapanış: gövde, yanıtlar ve "Daha fazla" satırı kadar kısalır; bitince kapalı hâl çizilir.
            const removed = (before?.querySelector('.videos-comment-replies')?.offsetHeight || 0)
                + (before?.querySelector('.is-more')?.offsetHeight || 0);
            this.animatingThreads = this.animatingThreads || new Set();
            this.animatingThreads.add(commentId);
            animateHeight(before, from, Math.max(from - removed, 0), () => {
                this.animatingThreads.delete(commentId);
                this.expandedThreads.delete(commentId);
                this.renderData();
                // "Yanıtları gizle" altta durduğundan, thread kısalınca üst yorum görünür alanda kalsın.
                this.threadElement(commentId)?.scrollIntoView({ block: 'nearest' });
            });
        }

        // Ana yazma kutusu (altta; satır içi görünümde üstte) ve yanıt kutusu aynı biçimdedir.
        composeHtml({ kind, threadId = '', value = '' }) {
            const author = ns.store.commentAuthor();
            const reply = kind === 'reply';
            const avatar = author?.name
                ? ns.personAvatarHtml({ seed: author.id, name: author.name, className: reply ? 'videos-avatar-xs' : 'videos-avatar-sm' })
                : `<span class="videos-avatar ${reply ? 'videos-avatar-xs' : 'videos-avatar-sm'} videos-comment-anon" aria-hidden="true"><i class="fa-solid fa-user"></i></span>`;
            // Ad sorulmaz: kişiye ilk yorumunda varsayılan bir ad atanır, Hesabım'dan değiştirilir. Telefonda ana kutu
            // tek satırdır (gri hap + yuvarlak gönder düğmesi); emoji, İptal ve Yorum yap düğmeleri orada gizlenir.
            return `<form class="videos-compose${reply ? ' is-reply' : ''}${value || reply ? ' is-open' : ''}" data-compose="${kind}" data-thread-id="${ns.escape(threadId)}" novalidate>
                ${avatar}
                <div class="videos-compose-main">
                    <textarea name="text" rows="1" maxlength="${MAX_TEXT_LENGTH}" placeholder="${reply ? 'Yanıt ekleyin...' : (window.matchMedia?.(WATCH_INLINE_QUERY).matches ? 'Yorum ekleyin...' : 'Yorum yazın...')}" aria-label="${reply ? 'Yanıtın' : 'Yorumun'}">${ns.escape(value)}</textarea>
                    <button type="submit" class="videos-compose-send" aria-label="${reply ? 'Yanıtla' : 'Yorum yap'}"${value.trim() ? '' : ' disabled'}><i class="fa-solid fa-paper-plane" aria-hidden="true"></i></button>
                    <div class="videos-compose-footer">
                        <button type="button" class="videos-comments-icon videos-compose-emoji" data-comment-action="emoji-menu" data-comment-id="emoji-${reply ? ns.escape(threadId) : 'main'}" aria-haspopup="menu" aria-label="Emoji ekle"><i class="fa-regular fa-face-smile" aria-hidden="true"></i></button>
                        <span class="videos-compose-buttons">
                            <button type="button" class="videos-compose-cancel" data-comment-action="compose-cancel">İptal</button>
                            <button type="submit" class="videos-compose-submit"${value.trim() ? '' : ' disabled'}>${reply ? 'Yanıtla' : 'Yorum yap'}</button>
                        </span>
                    </div>
                </div>
            </form>`;
        }

        renderCompose(value = null) {
            const current = this.composeSlot.querySelector('textarea[name="text"]');
            const text = value !== null ? value : current?.value || '';
            // Açık değer verilmişse (gönder/iptal sonrası "") kutu ilk hâline, yani kapalı ve tek satır hâline döner.
            const wasOpen = value === null && Boolean(this.composeSlot.querySelector('.videos-compose.is-open'));
            this.composeSlot.innerHTML = this.composeHtml({ kind: 'main', value: text });
            if (wasOpen) this.composeSlot.querySelector('.videos-compose')?.classList.add('is-open');
            this.autoGrow(this.composeSlot.querySelector('textarea'));
        }

        // Liste yeniden çizilince açık yanıt kutusunun odağı ve imleci korunur.
        restoreReplyFocus() {
            if (this.editing?.focus) {
                const field = this.list.querySelector('.videos-compose.is-edit textarea');
                if (field) {
                    this.editing.focus = false;
                    field.focus({ preventScroll: true });
                    field.setSelectionRange(field.value.length, field.value.length);
                    this.autoGrow(field);
                    field.closest('.videos-compose')?.scrollIntoView({ block: 'nearest' });
                }
            }
            if (!this.replying?.focus) return;
            const textarea = this.list.querySelector('.videos-compose.is-reply textarea');
            if (!textarea) return;
            this.replying.focus = false;
            textarea.focus({ preventScroll: true });
            textarea.setSelectionRange(textarea.value.length, textarea.value.length);
            this.autoGrow(textarea);
            textarea.closest('.videos-compose')?.scrollIntoView({ block: 'nearest' });
        }

        // 4 satırı aşan metinlerde "Devamını oku" gösterilir (ölçüm yalnız görünürken yapılabilir).
        measureTexts() {
            window.requestAnimationFrame(() => {
                if (!this.element.isConnected || !this.element.offsetParent) return;
                this.list.querySelectorAll('.videos-comment-text:not(.is-expanded)').forEach(text => {
                    const more = text.nextElementSibling;
                    if (more?.classList.contains('videos-comment-more')) more.hidden = text.scrollHeight <= text.clientHeight + 2;
                });
            });
        }

        autoGrow(textarea) {
            if (!textarea) return;
            textarea.style.height = 'auto';
            // scrollHeight kenarlığı içermez; eklenmezse son satırda gereksiz kaydırma oluşur.
            textarea.style.height = `${Math.min(textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight, 200)}px`;
        }

        youtubeCommentUrl(commentId) {
            return `https://www.youtube.com/watch?v=${encodeURIComponent(this.videoId)}&lc=${encodeURIComponent(commentId)}`;
        }

        // ---------- Açılır menüler ----------

        // `avoid` verilirse menü o öğeyle (yazma kutusu) çakışmadan hemen altına, yer yoksa hemen üstüne açılır.
        openPopup(button, html, kind, avoid = null) {
            if (this.popup?.dataset.kind === kind && this.popup.dataset.anchor === (button.dataset.commentId || kind)) {
                this.closePopup();
                return;
            }
            this.closePopup();
            const popup = document.createElement('div');
            popup.className = `videos-comments-popup is-${kind}`;
            popup.setAttribute('role', 'menu');
            popup.dataset.kind = kind;
            popup.dataset.anchor = button.dataset.commentId || kind;
            popup.innerHTML = html;
            this.element.appendChild(popup);
            const host = this.element.getBoundingClientRect();
            const rect = button.getBoundingClientRect();
            const width = popup.offsetWidth;
            const viewportBottom = Math.min(window.innerHeight, host.bottom) - 8;
            if (avoid) {
                const box = avoid.getBoundingClientRect();
                const below = viewportBottom - box.bottom - 6;
                const above = box.top - Math.max(host.top, 0) - 8;
                const placeBelow = below >= popup.offsetHeight || below >= above;
                popup.style.maxHeight = `${Math.max(Math.min(placeBelow ? below : above, popup.offsetHeight), 200)}px`;
                popup.style.left = `${Math.max(8, Math.min(box.left - host.left, host.width - width - 8))}px`;
                popup.style.top = `${placeBelow ? box.bottom - host.top + 6 : box.top - host.top - popup.offsetHeight - 6}px`;
            } else {
                popup.style.left = `${Math.max(8, Math.min(rect.right - host.left - width, host.width - width - 8))}px`;
                popup.style.top = `${rect.bottom - host.top + 4}px`;
                if (popup.getBoundingClientRect().bottom > viewportBottom) {
                    popup.style.top = `${Math.max(8, rect.top - host.top - popup.offsetHeight - 4)}px`;
                }
            }
            this.popup = popup;
            if (kind === 'emoji') {
                // Dokunmatik cihazda arama kutusuna odaklanmak klavyeyi açıp yazma kutusunu kaydırırdı.
                if (window.matchMedia('(pointer: fine)').matches) popup.querySelector('input')?.focus({ preventScroll: true });
                this.bindEmojiScroll(popup);
            } else popup.querySelector('button')?.focus({ preventScroll: true });
        }

        closePopup() {
            this.popup?.remove();
            this.popup = null;
        }

        openSortMenu(button) {
            const items = Object.entries(SORTS).map(([key, sort]) => `<button type="button" role="menuitemradio" aria-checked="${this.sort === key}" class="${this.sort === key ? 'is-selected' : ''}" data-comment-action="sort" data-sort="${key}">
                <strong>${sort.label}</strong><span>${sort.hint}</span>
            </button>`).join('');
            this.openPopup(button, items, 'sort');
        }

        // Kendi yorumunda Düzenle / Sil, başkasının yorumunda Bildir.
        openCommentMenu(button) {
            const id = ns.escape(button.dataset.commentId);
            const comment = findComment(this.data, button.dataset.commentId)?.comment;
            const mine = Boolean(comment?.authorId) && comment.authorId === myAuthorId();
            this.openPopup(button, mine
                ? `<button type="button" role="menuitem" data-comment-action="edit" data-comment-id="${id}"><i class="fa-regular fa-pen-to-square" aria-hidden="true"></i> Düzenle</button>
                   <button type="button" role="menuitem" data-comment-action="delete" data-comment-id="${id}"><i class="fa-regular fa-trash-can" aria-hidden="true"></i> Sil</button>`
                : `<button type="button" role="menuitem" data-comment-action="report-menu" data-comment-id="${id}"><i class="fa-regular fa-flag" aria-hidden="true"></i> Bildir</button>`, 'comment');
        }

        // Bildir: neden seçilir, sonra bildirim gönderilir.
        openReportMenu(button) {
            const id = ns.escape(button.dataset.commentId);
            const anchor = [...this.list.querySelectorAll('.videos-comment-menu-button')].find(item => item.dataset.commentId === button.dataset.commentId);
            this.openPopup(anchor || button, REPORT_REASONS.map(([reason, label]) => `<button type="button" role="menuitem" data-comment-action="report" data-reason="${reason}" data-comment-id="${id}">${label}</button>`).join(''), 'report');
        }

        startEdit(commentId) {
            const comment = findComment(this.data, commentId)?.comment;
            if (!comment) return;
            this.editing = { id: commentId, value: comment.text, focus: true };
            this.renderData();
        }

        openEmojiMenu(button) {
            this.emojiForm = button.closest('.videos-compose');
            const categories = ns.emojiCategories || [];
            const tabs = categories.map((category, index) => `<button type="button" class="${index === 0 ? 'is-active' : ''}" data-comment-action="emoji-tab" data-index="${index}" aria-label="${ns.escape(category.title)}" title="${ns.escape(category.title)}"><i class="${category.icon}" aria-hidden="true"></i></button>`).join('');
            this.openPopup(button, `<div class="videos-emoji-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" placeholder="Emoji ara" autocomplete="off" aria-label="Emoji ara"></div>
                <div class="videos-emoji-tabs">${tabs}</div>
                <div class="videos-emoji-scroll">${emojiSectionsHtml('')}</div>`, 'emoji', this.emojiForm);
        }

        // Arama kutusu: boşsa tüm kategoriler, doluysa eşleşen emojiler tek bölümde gösterilir.
        filterEmoji(input) {
            const scroll = this.popup?.querySelector('.videos-emoji-scroll');
            if (!scroll) return;
            scroll.innerHTML = emojiSectionsHtml(input.value);
            scroll.scrollTop = 0;
            this.popup.querySelector('.videos-emoji-tabs').hidden = Boolean(input.value.trim());
        }

        // Kaydırdıkça etkin kategori sekmesi güncellenir; sekmeye basınca ilgili bölüme gidilir.
        bindEmojiScroll(popup) {
            const scroll = popup.querySelector('.videos-emoji-scroll');
            scroll.addEventListener('scroll', () => {
                const sections = [...scroll.querySelectorAll('[data-emoji-section]')];
                const active = sections.filter(section => section.offsetTop <= scroll.scrollTop + 8).length - 1;
                popup.querySelectorAll('.videos-emoji-tabs button').forEach((tab, index) => tab.classList.toggle('is-active', index === Math.max(active, 0)));
            }, { passive: true });
        }

        gotoEmojiCategory(index) {
            const scroll = this.popup?.querySelector('.videos-emoji-scroll');
            const section = scroll?.querySelector(`[data-emoji-section="${index}"]`);
            if (scroll && section) scroll.scrollTo({ top: section.offsetTop, behavior: 'smooth' });
        }

        // Emojiyi yazma kutusunda imlecin olduğu yere ekler (seçili metin değiştirilir); sınır aşılmaz.
        insertEmoji(emoji) {
            const textarea = this.emojiForm?.querySelector('textarea[name="text"]');
            if (!textarea || !emoji) return;
            const selected = textarea.selectionEnd - textarea.selectionStart;
            if (textarea.value.length - selected + emoji.length > MAX_TEXT_LENGTH) return;
            textarea.setRangeText(emoji, textarea.selectionStart, textarea.selectionEnd, 'end');
            this.emojiForm.classList.add('is-open');
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            textarea.focus({ preventScroll: true });
        }

        // ---------- Olaylar ----------

        onClick(event) {
            if (this.popup && !event.target.closest('.videos-comments-popup, [data-comment-action="sort-menu"], [data-comment-action="comment-menu"], [data-comment-action="emoji-menu"]')) this.closePopup();
            const textarea = event.target.closest('.videos-compose textarea');
            if (textarea) textarea.closest('.videos-compose').classList.add('is-open');
            const button = event.target.closest('[data-comment-action]');
            if (!button) return;
            const action = button.dataset.commentAction;
            const commentId = button.dataset.commentId;
            if (ACCOUNT_ACTIONS[action] && !ns.signedInFor(ACCOUNT_ACTIONS[action])) {
                this.closePopup();
                return;
            }
            if (action === 'close') this.onClose?.();
            else if (action === 'retry') this.load({ force: true });
            else if (action === 'sort-menu') this.openSortMenu(button);
            else if (action === 'edit') {
                this.closePopup();
                this.startEdit(commentId);
            } else if (action === 'report-menu') this.openReportMenu(button);
            else if (action === 'report') {
                this.closePopup();
                this.report(commentId, button.dataset.reason);
            }
            else if (action === 'emoji-menu') this.openEmojiMenu(button);
            else if (action === 'emoji') this.insertEmoji(button.dataset.emoji);
            else if (action === 'emoji-tab') this.gotoEmojiCategory(button.dataset.index);
            else if (action === 'sort') {
                this.closePopup();
                if (this.sort !== button.dataset.sort) {
                    this.sort = button.dataset.sort === 'new' ? 'new' : 'top';
                    this.body.scrollTop = 0;
                    this.renderData();
                }
            } else if (action === 'comment-menu') this.openCommentMenu(button);
            else if (action === 'delete') {
                this.closePopup();
                this.confirmDelete(commentId);
            } else if (action === 'expand-text') {
                this.expandedTexts.add(commentId);
                button.hidden = true;
                button.previousElementSibling?.classList.add('is-expanded');
            } else if (action === 'toggle-replies') this.toggleReplies(commentId);
            else if (action === 'reply') this.openReply(button.dataset.threadId, commentId);
            else if (action === 'like' || action === 'dislike') this.react(commentId, action === 'like' ? 1 : -1);
            else if (action === 'compose-cancel') this.cancelCompose(button.closest('.videos-compose'));

        }

        onInput(event) {
            const field = event.target;
            if (field.matches?.('.videos-emoji-search input')) {
                this.filterEmoji(field);
                return;
            }
            const form = field.closest('.videos-compose');
            if (!form) return;
            if (field.name === 'text') {
                this.autoGrow(field);
                setSubmitDisabled(form, !field.value.trim());
                if (form.dataset.compose === 'reply' && this.replying) this.replying.value = field.value;
                if (form.dataset.compose === 'edit' && this.editing) this.editing.value = field.value;
            }
        }

        onKeydown(event) {
            if (event.key === 'Escape') {
                if (this.popup) {
                    event.stopPropagation();
                    this.closePopup();
                    return;
                }
                if (this.editing && event.target.closest?.('.videos-compose.is-edit')) {
                    event.stopPropagation();
                    this.editing = null;
                    this.renderData();
                    return;
                }
                if (this.mode !== 'inline') {
                    event.stopPropagation();
                    this.onClose?.();
                }
                return;
            }
            // Ctrl/⌘ + Enter gönderir; düz Enter yeni satırdır.
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target.name === 'text') {
                event.preventDefault();
                event.target.form?.requestSubmit();
            }
            // Panel içindeki tuşlar Shorts kısayollarını (oklar, boşluk, j/k/m) tetiklemez.
            if (this.mode !== 'inline') event.stopPropagation();
        }

        // Girişsiz kişi yorum kutusuna dokununca klavye açılmadan giriş kapısı gelir.
        onFocusIn(event) {
            const field = event.target.closest?.('.videos-compose textarea');
            if (!field || ns.signedInFor('Yorum yazmak')) return;
            field.blur();
            field.closest('.videos-compose').classList.remove('is-open');
        }

        onSubmit(event) {
            const form = event.target.closest('.videos-compose');
            if (!form) return;
            event.preventDefault();
            if (!ns.signedInFor('Yorum yazmak')) return;
            this.submit(form);
        }

        cancelCompose(form) {
            if (!form) return;
            if (form.dataset.compose === 'edit') {
                this.editing = null;
                this.renderData();
                return;
            }
            if (form.dataset.compose === 'reply') {
                this.replying = null;
                this.renderData();
                return;
            }
            this.renderCompose('');
            document.activeElement?.blur?.();
        }

        openReply(threadId, commentId) {
            if (!threadId) return;
            const found = findComment(this.data, commentId);
            // Yanıta yanıt verilirken (YouTube'daki gibi) aynı thread'e "@ad " önekiyle yazılır.
            const mention = found?.parent ? `${found.comment.authorName.startsWith('@') ? found.comment.authorName : `@${found.comment.authorName}`} ` : '';
            const keep = this.replying?.threadId === threadId ? this.replying.value : '';
            this.replying = { threadId, value: keep || mention, focus: true };
            this.renderData();
        }

        // ---------- Sunucu işlemleri ----------

        ensureAuthor() {
            return ensureCommentAuthor();
        }

        handleAuthError(error) {
            if (error?.status !== 401) return false;
            // Sunucu anahtarı tanımıyor: cihazdaki kimlik silinir, bir sonraki işlemde yenisi oluşur.
            ns.store.clearCommentAuthor();
            this.renderCompose();
            ns.toast('Yorum kimliğiniz yenilendi, lütfen tekrar deneyin');
            return true;
        }

        async react(commentId, value) {
            const data = this.data;
            const found = findComment(data, commentId);
            if (!found || this.reacting?.has(commentId)) return;
            this.reacting = this.reacting || new Set();
            const { comment } = found;
            const previous = { likes: comment.likes, myReaction: comment.myReaction };
            const next = comment.myReaction === value ? 0 : value;
            // İyimser güncelleme: düğme hemen değişir, sayı sunucunun yanıtıyla düzeltilir.
            comment.likes += (next === 1 ? 1 : 0) - (previous.myReaction === 1 ? 1 : 0);
            comment.myReaction = next;
            notify(this.videoId);
            this.reacting.add(commentId);
            try {
                await this.ensureAuthor();
                const body = await ns.api.setCommentReaction(this.videoId, commentId, next);
                comment.likes = Number(body.likes) || 0;
                comment.myReaction = body.myReaction;
            } catch (error) {
                comment.likes = previous.likes;
                comment.myReaction = previous.myReaction;
                if (!this.handleAuthError(error)) ns.toast(error.message || 'Tepki kaydedilemedi');
            } finally {
                this.reacting.delete(commentId);
                notify(this.videoId);
            }
        }

        async submitEdit(form) {
            const found = findComment(this.data, form.dataset.commentId);
            const text = form.querySelector('textarea[name="text"]').value.trim();
            if (!found || !text) return;
            if (text === found.comment.text) {
                this.editing = null;
                this.renderData();
                return;
            }
            this.busy = true;
            form.classList.add('is-busy');
            try {
                const body = await ns.api.editComment(this.videoId, found.comment.id, text);
                found.comment.text = body.text;
                found.comment.edited = true;
                this.editing = null;
                notify(this.videoId);
                ns.toast('Yorumunuz güncellendi');
            } catch (error) {
                if (!this.handleAuthError(error)) ns.toast(error.message || 'Yorum güncellenemedi');
            } finally {
                this.busy = false;
                form.classList.remove('is-busy');
            }
        }

        async report(commentId, reason) {
            try {
                await this.ensureAuthor();
                await ns.api.reportComment(this.videoId, commentId, reason);
                ns.toast('Bildirdiniz, teşekkürler');
            } catch (error) {
                if (!this.handleAuthError(error)) ns.toast(error.message || 'Bildirim gönderilemedi');
            }
        }

        async submit(form) {
            if (this.busy) return;
            if (form.dataset.compose === 'edit') {
                await this.submitEdit(form);
                return;
            }
            const textarea = form.querySelector('textarea[name="text"]');
            const text = textarea.value.trim();
            if (!text) return;
            const reply = form.dataset.compose === 'reply';
            const threadId = reply ? form.dataset.threadId : null;
            const videoId = this.videoId;
            this.busy = true;
            form.classList.add('is-busy');
            setSubmitDisabled(form, true);
            try {
                const body = await ns.api.postComment(videoId, { text, parentId: threadId });
                if (body.author) ns.store.setCommentAuthor(body.author);
                this.insertComment(videoId, body.comment, threadId);
                if (reply) {
                    this.replying = null;
                    this.expandedThreads.add(threadId);
                } else {
                    this.renderCompose('');
                    this.sort = 'top';
                    this.body.scrollTop = 0;
                }
                notify(videoId);
                // Yeni yorum/yanıt (yanıtsa açılan thread içinde) görünür alana getirilir.
                const added = [...this.list.querySelectorAll('[data-comment-id]')].find(item => item.dataset.commentId === body.comment?.id);
                added?.scrollIntoView({ block: 'nearest' });
                ns.toast(reply ? 'Yanıtınız eklendi' : 'Yorumun eklendi');
            } catch (error) {
                if (!this.handleAuthError(error)) ns.toast(error.message || 'Yorum gönderilemedi');
                setSubmitDisabled(form, false);
            } finally {
                this.busy = false;
                form.classList.remove('is-busy');
            }
        }

        insertComment(videoId, comment, threadId) {
            const data = dataByVideo.get(videoId);
            if (!data || !comment) return;
            data.count += 1;
            if (!threadId) {
                data.comments.unshift({ ...comment, replies: [] });
                return;
            }
            const parent = data.comments.find(item => item.id === threadId);
            if (!parent) return;
            parent.replies.push(comment);
            parent.replyCount = (parent.replyCount || 0) + 1;
        }

        confirmDelete(commentId) {
            // Onay kutusu videos-tab.js'tedir (aynı paket).
            ns.confirmDialog?.({ title: 'Yorum silinsin mi?', okLabel: 'Sil', onConfirm: () => this.deleteComment(commentId) });
        }

        async deleteComment(commentId) {
            const videoId = this.videoId;
            try {
                const body = await ns.api.deleteComment(videoId, commentId);
                const data = dataByVideo.get(videoId);
                if (data) {
                    const deleted = new Set(body.deleted || [commentId]);
                    const found = findComment(data, commentId);
                    if (found?.parent) {
                        found.parent.replies = found.parent.replies.filter(reply => !deleted.has(reply.id));
                        found.parent.replyCount = Math.max(0, (found.parent.replyCount || 0) - 1);
                    } else {
                        data.comments = data.comments.filter(comment => !deleted.has(comment.id));
                    }
                    data.count = Math.max(0, data.count - deleted.size);
                }
                notify(videoId);
                ns.toast('Yorum silindi');
            } catch (error) {
                if (!this.handleAuthError(error)) ns.toast(error.message || 'Yorum silinemedi');
            }
        }
    }

    // Girişli kişinin yorum adı hesabındaki addır (sunucunun yorum adı kuralına uydurulur: 2–30 karakter, harf ya
    // da rakamla başlar; yalnız harf, rakam, boşluk ve . _ -). Uymuyorsa null: kimlik varsayılan adı alır.
    function accountCommentName() {
        const account = window.RoTaKipAccount?.current?.().account;
        const raw = String(account?.name || account?.username || '').normalize('NFC');
        const name = raw.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[ ._-]+/, '').slice(0, 30).trim();
        return name.length >= 2 ? name : null;
    }

    // Yorum kimliği (rotakip:videos:comment-author) hesaba eşitlenir; adı hesabın adından farklıysa sessizce düzeltilir.
    let nameSync = null;
    function syncAuthorWithAccount() {
        const name = accountCommentName();
        const author = ns.store.commentAuthor();
        if (!name || !author || author.name === name || nameSync === name) return;
        nameSync = name;
        controller.renameAuthor(name)
            .catch(error => console.warn('Yorum adı hesapla eşitlenemedi:', error))
            .finally(() => { nameSync = null; });
    }

    // Cihazda yorum kimliği yoksa sunucudan bir kimlik alır: girişliyse hesabın adıyla, değilse varsayılan adla
    // ("Okur 1234"). Aynı anda gelen çağrılar tek istek paylaşır; böylece Hesabım ile yorum kutusu art arda açılsa da
    // çift kimlik oluşmaz.
    let authorRequest = null;
    function ensureCommentAuthor() {
        const current = ns.store.commentAuthor();
        if (current) {
            syncAuthorWithAccount();
            return Promise.resolve(current);
        }
        if (!authorRequest) {
            authorRequest = ns.api.createCommentAuthor(accountCommentName())
                .then(body => ns.store.commentAuthor() || ns.store.setCommentAuthor(body.author))
                .finally(() => { authorRequest = null; });
        }
        return authorRequest;
    }

    // ---------- Yerleşim ----------

    const controller = {
        page: null,
        slot: null,
        teaser: null,
        inline: null,
        watchVideoId: '',
        sheet: null,
        sheetPanel: null,
        sheetContext: '',
        sheetState: 'half',
        side: null,
        sidePanel: null,

        init(page) {
            if (this.page) return;
            this.page = page;
            this.slot = page.querySelector('#videosWatchComments');
            if (this.slot) {
                this.slot.innerHTML = '<button type="button" class="videos-comments-teaser" data-comments-open aria-label="Yorumları aç"></button><div class="videos-comments-inline"></div>';
                this.teaser = this.slot.querySelector('.videos-comments-teaser');
                this.inline = new CommentsPanel(this.slot.querySelector('.videos-comments-inline'), 'inline', {
                    onRendered: () => this.renderTeaser()
                });
                this.teaser.addEventListener('click', () => this.openSheet(this.watchVideoId, 'watch'));
            }
            ns.store.subscribe(type => {
                if (type !== 'comment-author') return;
                panels.forEach(panel => {
                    panel.renderCompose();
                    if (panel.data) panel.renderData();
                });
            });
            // Ekran genişliği eşikleri aşınca açık paneller kapanır (yerleşim değişir).
            [SHORTS_SIDE_QUERY, WATCH_INLINE_QUERY].forEach(query => {
                window.matchMedia?.(query).addEventListener?.('change', () => this.closeAll());
            });
            window.addEventListener('resize', () => this.positionSheet(), { passive: true });
            // Odak panelin dışındayken de Esc açık alt sayfayı / yan paneli kapatır.
            document.addEventListener('keydown', event => {
                if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.videos-confirm-backdrop')) return;
                if ((this.sheet && !this.sheet.hidden) || (this.side && !this.side.hidden)) this.closeAll();
            });
        },

        // ---------- İzleme sayfası ----------

        showWatch(video) {
            if (!this.inline || !video?.id) return;
            this.watchVideoId = video.id;
            this.inline.setVideo(video.id, video);
            this.renderTeaser();
            // Alt sayfa açıkken başka videoya geçildiyse (ör. otomatik oynatma) alt sayfa da yeni videoyu gösterir.
            if (this.sheet && !this.sheet.hidden && this.sheetContext === 'watch') this.sheetPanel.setVideo(video.id, video);
            this.inline.measureTexts();
        },

        // Telefonda (≤768px) yorumlar yerine kompakt bir kart görünür: başlık + ilk yorum (ya da yazma daveti).
        renderTeaser() {
            if (!this.teaser) return;
            const data = dataByVideo.get(this.watchVideoId);
            const meta = ns.videos.get(this.watchVideoId);
            const count = data ? data.count : meta?.comments || 0;
            const disabled = data ? data.disabled : meta?.commentsDisabled;
            const first = data && !data.disabled ? sortComments(data.comments, 'top')[0] : null;
            const author = ns.store.commentAuthor();
            // Yorumlar yüklenirken kartta yazma daveti yerine boş avatar dairesi durur.
            const loading = !data && !disabled && (this.inline?.state === 'loading' || this.inline?.state === 'idle');
            let body;
            if (loading) body = '<span class="videos-comments-teaser-skel" aria-hidden="true"></span>';
            else if (disabled) body = '<span class="videos-comments-teaser-text is-muted">Bu videoda yorumlar kapalı.</span>';
            else if (first) body = `${avatarFor(first, 'videos-avatar-xs')}<span class="videos-comments-teaser-text">${ns.escape(first.text)}</span>`;
            else {
                body = `${author?.name ? ns.personAvatarHtml({ seed: author.id, name: author.name, className: 'videos-avatar-xs' }) : '<span class="videos-avatar videos-avatar-xs videos-comment-anon" aria-hidden="true"><i class="fa-solid fa-user"></i></span>'}<span class="videos-comments-teaser-input">Yorum yazın...</span>`;
            }
            if (!loading && this.teaser.querySelector('.videos-comments-teaser-skel')) ns.markRevealing(this.teaser);
            this.teaser.innerHTML = `<span class="videos-comments-teaser-head"><strong>Yorumlar</strong>${count > 0 ? `<span>${ns.escape(formatCount(count))}</span>` : ''}</span>
                <span class="videos-comments-teaser-body">${body}</span>`;
        },

        // ---------- Alt sayfa ----------

        ensureSheet() {
            if (this.sheet) return;
            const sheet = document.createElement('div');
            sheet.className = 'videos-comments-sheet';
            sheet.hidden = true;
            sheet.innerHTML = '<div class="videos-comments-sheet-panel"></div>';
            document.body.appendChild(sheet);
            this.sheet = sheet;
            this.sheetPanel = new CommentsPanel(sheet.firstElementChild, 'sheet', { onClose: () => this.closeSheet() });
            this.bindSheetDrag(sheet);
        },

        // Başlık satırından tutup aşağı çekince alt sayfa kapanır: yeterince çekilince ya da hızlı bırakılınca
        // kapanır, aksi halde yerine döner. Shorts'ta yukarı çekilince tam boy olur (yarım ⇄ tam; bırakınca en yakın
        // ya da fırlatma yönündeki boya oturur) ve video sayfanın üstünde kalan alana küçülür.
        // Düğmelere basış kısa kalırsa tıklama olarak çalışmaya devam eder.
        bindSheetDrag(sheet) {
            const DRAG_START_PX = 6;
            const CLOSE_DISTANCE_RATIO = 0.25;
            const FLING_VELOCITY = 0.6;
            let drag = null;

            // Sayfanın görünen üst kenarı `top`: yarım boyun üstünde sayfa uzar, altında yarım boy aşağı kayar.
            const place = top => {
                const rest = drag.resizable ? Math.min(top, drag.halfTop) : drag.baseTop;
                sheet.style.setProperty('--sheet-top', `${rest}px`);
                sheet.style.transform = top > rest ? `translateY(${top - rest}px)` : '';
                if (drag.resizable) ns.shorts.fitAbove(top);
            };

            const finish = event => {
                if (!drag || (event && event.pointerId !== drag.pointerId)) return;
                const { moved, top, halfTop, resizable, lastY, lastTime, startY, startTime, head } = drag;
                drag = null;
                sheet.classList.remove('is-dragging');
                if (head.hasPointerCapture?.(event?.pointerId)) head.releasePointerCapture(event.pointerId);
                if (!moved) return;
                // Sürüklemeden sonra gelen tıklama (✕/Sırala üzerinde bırakılmışsa) yutulur.
                sheet.addEventListener('click', swallow, { capture: true, once: true });
                window.setTimeout(() => sheet.removeEventListener('click', swallow, { capture: true }), 0);
                const velocity = (lastY - startY) / Math.max(1, lastTime - startTime);
                const cancelled = event?.type === 'pointercancel';
                const halfHeight = window.innerHeight - halfTop;
                if (!cancelled && top > halfTop && (top - halfTop > halfHeight * CLOSE_DISTANCE_RATIO || velocity > FLING_VELOCITY)) {
                    sheet.style.transform = 'translateY(100%)';
                    if (resizable) ns.shorts.fitAbove(null, true);
                    window.setTimeout(() => this.closeSheet(), 200);
                    return;
                }
                sheet.style.transform = '';
                if (resizable && !cancelled) {
                    let state = top < halfTop / 2 ? 'full' : 'half';
                    if (top < halfTop && Math.abs(velocity) > FLING_VELOCITY) state = velocity < 0 ? 'full' : 'half';
                    if (top >= halfTop) state = 'half';
                    this.sheetState = state;
                }
                this.positionSheet(true);
            };
            const swallow = event => {
                event.stopPropagation();
                event.preventDefault();
            };

            sheet.addEventListener('pointerdown', event => {
                const head = event.target.closest('.videos-comments-head');
                if (!head || drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
                const baseTop = Math.round(sheet.getBoundingClientRect().top);
                const resizable = this.sheetContext === 'shorts';
                drag = {
                    pointerId: event.pointerId,
                    head,
                    startY: event.clientY,
                    startTime: event.timeStamp,
                    lastY: event.clientY,
                    lastTime: event.timeStamp,
                    baseTop,
                    top: baseTop,
                    halfTop: resizable ? this.shortsHalfTop() : baseTop,
                    resizable,
                    moved: false
                };
            });
            sheet.addEventListener('pointermove', event => {
                if (!drag || event.pointerId !== drag.pointerId) return;
                const delta = event.clientY - drag.startY;
                if (!drag.moved) {
                    if (Math.abs(delta) < DRAG_START_PX) return;
                    drag.moved = true;
                    drag.head.setPointerCapture?.(event.pointerId);
                    this.sheetPanel.closePopup();
                    sheet.classList.add('is-dragging');
                }
                drag.top = Math.max(drag.resizable ? 0 : drag.baseTop, drag.baseTop + delta);
                drag.lastY = event.clientY;
                drag.lastTime = event.timeStamp;
                place(drag.top);
            });
            sheet.addEventListener('pointerup', finish);
            sheet.addEventListener('pointercancel', finish);
        },

        // Shorts'ta yarım boy sayfa ekranın alt %70'ini kaplar.
        shortsHalfTop() {
            return Math.round(window.innerHeight * 0.3);
        },

        // İzleme sayfasında alt sayfa yapışkan oynatıcının altından başlar. Shorts'ta yarım (alt %70) ya da tam boydur
        // (sheetState); short sayfanın üstünde kalan alana küçülür, tam boyda görünmez.
        positionSheet(animate = false) {
            if (!this.sheet || this.sheet.hidden) return;
            let top = '';
            if (this.sheetContext === 'watch') {
                const stage = this.page?.querySelector('.videos-watch-stage');
                const bottom = stage?.getBoundingClientRect().bottom || 0;
                if (bottom > 0) top = `${Math.round(bottom)}px`;
            } else if (this.sheetContext === 'shorts') {
                const px = this.sheetState === 'full' ? 0 : this.shortsHalfTop();
                top = `${px}px`;
                ns.shorts.fitAbove(px, animate);
            }
            this.sheet.style.setProperty('--sheet-top', top || '30dvh');
        },

        openSheet(videoId, context, meta = null) {
            if (!ns.isVideoId(videoId)) return;
            this.ensureSheet();
            const wasHidden = this.sheet.hidden;
            // Shorts dışına geçilince küçültülmüş short eski hâline döner.
            if (!wasHidden && this.sheetContext === 'shorts' && context !== 'shorts') ns.shorts.fitAbove(null);
            if (wasHidden) this.sheetState = 'half';
            this.sheetContext = context;
            this.sheet.dataset.context = context;
            this.page?.classList.toggle('has-shorts-sheet', context === 'shorts');
            this.sheetPanel.setVideo(videoId, meta || ns.videos.get(videoId) || null);
            this.sheet.hidden = false;
            this.positionSheet(wasHidden);
            document.body.classList.add('videos-comments-sheet-open');
            this.sheetPanel.measureTexts();
            // Kapat düğmesine otomatik odak verilmez: odak halkası ✕'in etrafında daire olarak görünüyordu (Esc zaten kapatır).
            if (wasHidden) window.requestAnimationFrame(() => this.sheet?.classList.add('is-open'));
            this.syncShortsButtons();
        },

        closeSheet() {
            if (!this.sheet || this.sheet.hidden) return;
            this.sheet.classList.remove('is-open', 'is-dragging');
            this.sheet.style.transform = '';
            this.sheet.hidden = true;
            this.sheetPanel.closePopup();
            if (this.sheetContext === 'shorts') ns.shorts.fitAbove(null, true);
            this.page?.classList.remove('has-shorts-sheet');
            document.body.classList.remove('videos-comments-sheet-open');
            this.syncShortsButtons();
        },

        // ---------- Shorts ----------

        ensureSide() {
            if (this.side || !this.page) return;
            const view = this.page.querySelector('.videos-view[data-view="shorts"]');
            if (!view) return;
            const side = document.createElement('div');
            side.className = 'videos-comments-side';
            side.hidden = true;
            view.appendChild(side);
            this.side = side;
            this.sidePanel = new CommentsPanel(side, 'side', { onClose: () => this.closeSide() });
        },

        isShortOpen(videoId) {
            return (this.side && !this.side.hidden && this.sidePanel.videoId === videoId)
                || (this.sheet && !this.sheet.hidden && this.sheetContext === 'shorts' && this.sheetPanel.videoId === videoId);
        },

        toggleShort(video) {
            if (!video?.id) return;
            if (this.isShortOpen(video.id)) {
                this.closeAll();
                return;
            }
            if (window.matchMedia?.(SHORTS_SIDE_QUERY).matches) {
                this.ensureSide();
                if (!this.side) return;
                this.sidePanel.setVideo(video.id, video);
                const wasHidden = this.side.hidden;
                this.side.hidden = false;
                this.page.classList.add('has-shorts-comments');
                this.sidePanel.measureTexts();
                if (wasHidden) window.requestAnimationFrame(() => ns.shorts.positionLayer());
                this.syncShortsButtons();
                return;
            }
            this.openSheet(video.id, 'shorts', video);
        },

        // Panel açıkken başka bir short'a geçilirse panel yeni short'un yorumlarını gösterir.
        followShort(video) {
            if (!video?.id) return;
            if (this.side && !this.side.hidden) this.sidePanel.setVideo(video.id, video);
            if (this.sheet && !this.sheet.hidden && this.sheetContext === 'shorts') this.sheetPanel.setVideo(video.id, video);
            this.syncShortsButtons();
        },

        closeSide() {
            if (!this.side || this.side.hidden) return;
            this.side.hidden = true;
            this.sidePanel.closePopup();
            this.page.classList.remove('has-shorts-comments');
            window.requestAnimationFrame(() => ns.shorts.positionLayer());
            this.syncShortsButtons();
        },

        closeAll() {
            this.closeSheet();
            this.closeSide();
        },

        // Shorts "Yorumlar" düğmesinin sayısı ve basılı durumu.
        syncShortsButtons() {
            this.page?.querySelectorAll('[data-action="short-comments"]').forEach(button => {
                const open = this.isShortOpen(button.dataset.videoId);
                button.classList.toggle('is-active', open);
                button.setAttribute('aria-expanded', open ? 'true' : 'false');
            });
        },

        syncCounts(videoId) {
            const data = dataByVideo.get(videoId);
            if (!data) return;
            const video = ns.videos.get(videoId);
            if (video) video.comments = Math.max(0, data.count);
            this.page?.querySelectorAll(`[data-action="short-comments"][data-video-id="${videoId}"] span`).forEach(label => {
                label.textContent = ns.shortCommentsLabel(data.count);
            });
            if (videoId === this.watchVideoId) this.renderTeaser();
        }
    };

    // Hesabım'dan yorum adı değiştirilir (ya da henüz kimlik yoksa seçilen adla oluşturulur). Yazarın bellekteki
    // eski yorumları da yeni adı gösterir; sunucu kayıtlı yorumları zaten günceller. Hata olursa fırlatır.
    controller.ensureAuthor = ensureCommentAuthor;
    controller.accountName = accountCommentName;
    window.addEventListener('rotakip:account-changed', syncAuthorWithAccount);
    // Girişten sonra hesaptaki yorum kimliği cihaza gelince (account-sync) adı da denetlenir.
    ns.store.subscribe(type => {
        if (type === 'comment-author') syncAuthorWithAccount();
    });

    controller.renameAuthor = async function renameAuthor(name) {
        const clean = String(name || '').trim();
        let body;
        try {
            body = ns.store.commentAuthor() ? await ns.api.renameCommentAuthor(clean) : await ns.api.createCommentAuthor(clean);
        } catch (error) {
            if (error?.status !== 401) throw error;
            // Sunucu anahtarı tanımıyor: eski kimlik bırakılıp seçilen adla yenisi oluşturulur.
            ns.store.clearCommentAuthor();
            body = await ns.api.createCommentAuthor(clean);
        }
        dataByVideo.forEach(data => data.comments.forEach(comment => {
            [comment, ...comment.replies].forEach(item => {
                if (item.authorId === body.author.id) item.authorName = body.author.name;
            });
        }));
        return ns.store.setCommentAuthor(body.author);
    };

    ns.shortCommentsLabel = count => formatCount(count);
    ns.comments = controller;
})();
