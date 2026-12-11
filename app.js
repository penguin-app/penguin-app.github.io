/* ==========================================================================
   Penguin — Scroll Choreography, Sculptural Depth & GitHub APK Auto-Sync
   ========================================================================== */

(() => {
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasFinePointer = window.matchMedia("(pointer: fine)").matches;

  let resolvedApkUrl = null;
  let resolvedApkName = "penguin-alpha.apk";
  let releaseCheckComplete = false;

  /* ------------------------------------------------------------------------
     1. Architectural Toast Helper
     ------------------------------------------------------------------------ */
  const toastEl = document.getElementById("siteToast");
  const toastTextEl = document.getElementById("siteToastText");
  let toastTimer = null;

  function showToast(message, durationMs = 4200) {
    if (!toastEl || !toastTextEl) return;
    window.clearTimeout(toastTimer);
    toastTextEl.textContent = message;
    toastEl.hidden = false;
    requestAnimationFrame(() => {
      toastEl.classList.add("is-visible");
    });

    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-visible");
      window.setTimeout(() => {
        if (!toastEl.classList.contains("is-visible")) {
          toastEl.hidden = true;
        }
      }, 300);
    }, durationMs);
  }

  /* ------------------------------------------------------------------------
     2. Unified Transform Composer for Sculptural Layers
     ------------------------------------------------------------------------ */
  function renderLayerTransform(el) {
    const px = el._tiltX || 0;
    const py = (el._parallaxY || 0) + (el._tiltY || 0);
    el.style.transform = `translate3d(${px.toFixed(2)}px, ${py.toFixed(2)}px, 0)`;
  }

  /* ------------------------------------------------------------------------
     3. 60fps Scroll Progress Hairline, Topbar State & Scroll Parallax
     ------------------------------------------------------------------------ */
  const scrollHairline = document.getElementById("scrollHairline");
  const topbar = document.getElementById("topbar");
  const navLinks = Array.from(document.querySelectorAll(".topbar-link[data-nav]"));
  const trackedSections = navLinks
    .map((link) => ({
      id: link.dataset.nav,
      el: document.getElementById(link.dataset.nav)
    }))
    .filter((item) => Boolean(item.el));

  const parallaxItems = Array.from(document.querySelectorAll("[data-parallax]")).map((el) => ({
    el,
    speed: parseFloat(el.dataset.parallax || "0")
  }));
  const marqueeViewport = document.querySelector(".marquee-viewport");

  let scrollTicking = false;

  function updateOnScroll() {
    scrollTicking = false;
    const scrollY = window.scrollY || window.pageYOffset;
    const viewportH = window.innerHeight || 1;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - viewportH);
    const progress = Math.min(1, Math.max(0, scrollY / maxScroll));

    if (scrollHairline) {
      scrollHairline.style.transform = `scaleX(${progress.toFixed(4)})`;
    }

    if (topbar) {
      topbar.classList.toggle("is-compact", scrollY > 32);
    }

    let activeSectionId = "";
    for (const item of trackedSections) {
      const rect = item.el.getBoundingClientRect();
      if (rect.top <= viewportH * 0.36) {
        activeSectionId = item.id;
      }
    }
    for (const link of navLinks) {
      link.classList.toggle("is-active", link.dataset.nav === activeSectionId);
    }

    if (!prefersReducedMotion) {
      if (marqueeViewport) {
        const shift = Math.max(-44, Math.min(44, (scrollY % 1800) * -0.024));
        marqueeViewport.style.setProperty("--marquee-shift", `${shift.toFixed(1)}px`);
      }

      const maxOffset = window.innerWidth < 768 ? 10 : 26;
      for (const item of parallaxItems) {
        const rect = item.el.getBoundingClientRect();
        if (rect.bottom < -120 || rect.top > viewportH + 120) continue;
        const centerDelta = rect.top + rect.height * 0.5 - viewportH * 0.5;
        const rawOffset = centerDelta * item.speed;
        item.el._parallaxY = Math.max(-maxOffset, Math.min(maxOffset, rawOffset));
        renderLayerTransform(item.el);
      }
    }
  }

  function requestScrollTick() {
    if (!scrollTicking) {
      scrollTicking = true;
      requestAnimationFrame(updateOnScroll);
    }
  }

  window.addEventListener("scroll", requestScrollTick, { passive: true });
  window.addEventListener("resize", requestScrollTick, { passive: true });
  updateOnScroll();

  /* ------------------------------------------------------------------------
     4. Mobile Navigation Drawer
     ------------------------------------------------------------------------ */
  const menuToggle = document.getElementById("menuToggle");
  const mobileDrawer = document.getElementById("mobileDrawer");

  function closeMobileDrawer() {
    if (!menuToggle || !mobileDrawer) return;
    menuToggle.setAttribute("aria-expanded", "false");
    mobileDrawer.hidden = true;
  }

  if (menuToggle && mobileDrawer) {
    menuToggle.addEventListener("click", () => {
      const expanded = menuToggle.getAttribute("aria-expanded") === "true";
      menuToggle.setAttribute("aria-expanded", String(!expanded));
      mobileDrawer.hidden = expanded;
    });

    mobileDrawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", closeMobileDrawer);
    });

    document.addEventListener("click", (e) => {
      if (!mobileDrawer.hidden && topbar && !topbar.contains(e.target)) {
        closeMobileDrawer();
      }
    });
  }

  /* ------------------------------------------------------------------------
     5. Choreographed Split-Line, Card, Chapter & Counter Observers
     ------------------------------------------------------------------------ */
  const revealTargets = Array.from(
    document.querySelectorAll("[data-split-reveal], .reveal-up")
  );

  if ("IntersectionObserver" in window && !prefersReducedMotion) {
    const revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            revealObserver.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -36px 0px" }
    );

    revealTargets.forEach((el) => revealObserver.observe(el));

    const chapterEls = document.querySelectorAll("[data-chapter]");
    const chapterObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          entry.target.classList.toggle("is-active", entry.isIntersecting);
        }
      },
      { threshold: 0.32 }
    );
    chapterEls.forEach((el) => chapterObserver.observe(el));
  } else {
    revealTargets.forEach((el) => el.classList.add("is-revealed"));
    document.querySelectorAll("[data-chapter]").forEach((el) => el.classList.add("is-active"));
  }

  /* Smooth numeral count-up in Signature Numbers Band */
  const countEls = Array.from(document.querySelectorAll("[data-count]"));
  function animateCount(el) {
    const target = parseInt(el.dataset.count || "0", 10);
    if (!target || prefersReducedMotion) {
      el.textContent = String(target);
      return;
    }
    const duration = 900;
    const start = performance.now();

    function frame(now) {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 4);
      el.textContent = String(Math.round(target * eased));
      if (elapsed < 1) {
        requestAnimationFrame(frame);
      } else {
        el.textContent = String(target);
      }
    }
    requestAnimationFrame(frame);
  }

  if ("IntersectionObserver" in window && countEls.length > 0) {
    const countObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            animateCount(entry.target);
            countObserver.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.5 }
    );
    countEls.forEach((el) => countObserver.observe(el));
  }

  /* ------------------------------------------------------------------------
     6. Magnetic CTA Buttons & Hero Sculpture Pointer Parallax (Desktop)
     ------------------------------------------------------------------------ */
  if (hasFinePointer && !prefersReducedMotion) {
    document.querySelectorAll(".magnetic").forEach((btn) => {
      btn.addEventListener("pointermove", (e) => {
        const rect = btn.getBoundingClientRect();
        const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.17;
        const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.17;
        btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      });

      btn.addEventListener("pointerleave", () => {
        btn.style.transform = "";
      });
    });

    const heroSculpture = document.getElementById("heroSculpture");
    const tiltLayers = heroSculpture
      ? Array.from(heroSculpture.querySelectorAll("[data-tilt-layer]"))
      : [];

    if (heroSculpture && tiltLayers.length > 0) {
      heroSculpture.addEventListener("pointermove", (e) => {
        const rect = heroSculpture.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;

        for (const layer of tiltLayers) {
          const depth = parseFloat(layer.dataset.tiltLayer || "16");
          layer._tiltX = nx * depth;
          layer._tiltY = ny * (depth * 0.75);
          renderLayerTransform(layer);
        }
      });

      heroSculpture.addEventListener("pointerleave", () => {
        for (const layer of tiltLayers) {
          layer._tiltX = 0;
          layer._tiltY = 0;
          renderLayerTransform(layer);
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     7. Smooth FAQ Accordion
     ------------------------------------------------------------------------ */
  const faqItems = Array.from(document.querySelectorAll(".faq-item"));
  faqItems.forEach((item) => {
    const trigger = item.querySelector(".faq-question");
    if (!trigger) return;

    trigger.addEventListener("click", () => {
      const isOpen = item.classList.contains("is-open");
      faqItems.forEach((other) => {
        if (other !== item) {
          other.classList.remove("is-open");
          other.querySelector(".faq-question")?.setAttribute("aria-expanded", "false");
        }
      });
      item.classList.toggle("is-open", !isOpen);
      trigger.setAttribute("aria-expanded", String(!isOpen));
    });
  });

  /* ------------------------------------------------------------------------
     8. Accessible Modal System (QR Code & Privacy Summary)
     ------------------------------------------------------------------------ */
  let activeModal = null;
  let lastFocusedTrigger = null;

  function openModal(modalEl, triggerEl = null) {
    if (!modalEl) return;
    lastFocusedTrigger = triggerEl || document.activeElement;
    activeModal = modalEl;
    modalEl.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => {
      modalEl.classList.add("is-visible");
      modalEl.querySelector("[data-close-modal]")?.focus();
    });
  }

  function closeModal(modalEl) {
    if (!modalEl) return;
    modalEl.classList.remove("is-visible");
    document.body.style.overflow = "";
    activeModal = null;
    window.setTimeout(() => {
      if (!modalEl.classList.contains("is-visible")) {
        modalEl.hidden = true;
      }
    }, 280);
    if (lastFocusedTrigger && typeof lastFocusedTrigger.focus === "function") {
      lastFocusedTrigger.focus();
    }
  }

  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal(overlay);
    });
    overlay.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(overlay));
    });
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (activeModal) {
        closeModal(activeModal);
      } else if (mobileDrawer && !mobileDrawer.hidden) {
        closeMobileDrawer();
      }
    }
  });

  /* QR Modal Wiring */
  const qrModal = document.getElementById("qrModal");
  const qrCodeImg = document.getElementById("qrCodeImg");
  const qrFallback = document.getElementById("qrFallback");
  const qrUrlText = document.getElementById("qrUrlText");
  const copyQrUrlBtn = document.getElementById("copyQrUrlBtn");

  function getDownloadShareUrl() {
    if (resolvedApkUrl) return resolvedApkUrl;
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}#download`;
  }

  function handleOpenQr(triggerEl) {
    if (!qrModal) return;
    const targetUrl = getDownloadShareUrl();
    if (qrUrlText) qrUrlText.textContent = targetUrl;

    if (qrCodeImg) {
      if (qrFallback) qrFallback.hidden = true;
      qrCodeImg.hidden = false;
      qrCodeImg.onload = () => {
        qrCodeImg.hidden = false;
        if (qrFallback) qrFallback.hidden = true;
      };
      qrCodeImg.onerror = () => {
        qrCodeImg.hidden = true;
        if (qrFallback) qrFallback.hidden = false;
      };
      qrCodeImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&color=07070C&bgcolor=FFFFFF&data=${encodeURIComponent(targetUrl)}`;
    }
    openModal(qrModal, triggerEl);
  }

  document.getElementById("openQrBtn")?.addEventListener("click", (e) => {
    handleOpenQr(e.currentTarget);
  });
  document.getElementById("passQrTrigger")?.addEventListener("click", (e) => {
    handleOpenQr(e.currentTarget);
  });

  copyQrUrlBtn?.addEventListener("click", async () => {
    const url = getDownloadShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      copyQrUrlBtn.textContent = "Copied";
      showToast("Link copied to clipboard.");
      window.setTimeout(() => {
        copyQrUrlBtn.textContent = "Copy";
      }, 1800);
    } catch (_) {
      showToast("Copy the link displayed in the box.");
    }
  });

  /* Privacy Modal Wiring */
  const privacyModal = document.getElementById("privacyModal");
  document.getElementById("openPrivacyBtn")?.addEventListener("click", (e) => {
    openModal(privacyModal, e.currentTarget);
  });

  /* ------------------------------------------------------------------------
     9. GitHub Release Auto-Sync (Resolves Latest Non-Draft .apk Asset)
     ------------------------------------------------------------------------ */
  const apkLinks = Array.from(document.querySelectorAll(".js-apk-download"));
  const releaseNotice = document.getElementById("releaseNotice");

  function showPendingReleaseNotice() {
    const msg =
      "The latest Android Alpha APK is currently being packaged for public release. Check back shortly or reach penguin4ug@gmail.com for early access.";
    if (releaseNotice) {
      releaseNotice.innerHTML =
        'The latest Android Alpha APK is being packaged for public release. Check back shortly or write <a href="mailto:penguin4ug@gmail.com">penguin4ug@gmail.com</a> for direct access.';
      releaseNotice.hidden = false;
    }
    showToast(msg, 4800);
  }

  apkLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      if (resolvedApkUrl) {
        showToast(`Downloading ${resolvedApkName}…`, 3200);
        return;
      }

      e.preventDefault();
      const downloadSection = document.getElementById("download");
      if (downloadSection) {
        downloadSection.scrollIntoView({
          behavior: prefersReducedMotion ? "auto" : "smooth",
          block: "start"
        });
      }

      if (releaseCheckComplete) {
        showPendingReleaseNotice();
      } else {
        showToast("Checking latest Android Alpha release…", 2400);
      }
    });
  });

  function formatBytesToMb(bytes) {
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
      return "Direct APK";
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatReleaseDate(isoDate) {
    if (!isoDate) return "Latest Alpha";
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return "Latest Alpha";
    return parsed.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  }

  function applyResolvedRelease(release, asset) {
    resolvedApkUrl = asset.browser_download_url;
    resolvedApkName = asset.name || "penguin-alpha.apk";

    const tag = release.tag_name || "v0.1.0-alpha";
    const sizeText = formatBytesToMb(asset.size);
    const dateText = formatReleaseDate(release.published_at || asset.updated_at);
    const isAlpha = Boolean(release.prerelease) || /alpha|beta|rc/i.test(tag);

    const heroVerEl = document.getElementById("heroReleaseVersion");
    const heroSizeEl = document.getElementById("heroReleaseSize");
    const relVerEl = document.getElementById("releaseVersion");
    const relSizeEl = document.getElementById("releaseSize");
    const relDateEl = document.getElementById("releaseDate");
    const passVerEl = document.getElementById("passVersion");
    const passChannelEl = document.getElementById("passChannel");
    const primaryLabelEl = document.getElementById("primaryDownloadLabel");

    if (heroVerEl) heroVerEl.textContent = tag;
    if (heroSizeEl) heroSizeEl.textContent = sizeText;
    if (relVerEl) relVerEl.textContent = tag;
    if (relSizeEl) relSizeEl.textContent = sizeText;
    if (relDateEl) relDateEl.textContent = dateText;
    if (passVerEl) passVerEl.textContent = tag;
    if (passChannelEl) passChannelEl.textContent = isAlpha ? "PUBLIC ALPHA" : "STABLE APK";
    if (primaryLabelEl) {
      primaryLabelEl.textContent = isAlpha
        ? `Download Alpha (${tag})`
        : `Download APK (${tag})`;
    }

    if (releaseNotice) {
      releaseNotice.hidden = true;
    }

    apkLinks.forEach((link) => {
      link.href = resolvedApkUrl;
      link.dataset.apkReady = "true";
    });
  }

  async function resolveLatestApkRelease() {
    const hostname = (window.location.hostname || "").toLowerCase();
    const hostOwner = hostname.endsWith(".github.io")
      ? hostname.replace(".github.io", "").trim()
      : "";

    let remoteRepos = [];
    try {
      const cfgRes = await fetch(
        "https://yeydspjcnjvpxivgodmy.supabase.co/rest/v1/app_release_config?select=github_repos&id=eq.1",
        {
          headers: {
            apikey:
              "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlleWRzcGpjbmp2cHhpdmdvZG15Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcwMDUzOTUsImV4cCI6MjA4MjU4MTM5NX0.jCgC7HKOLWRO9QypMqaLVn73QQ5Dd_9bSVk4MOo9MNE"
          }
        }
      );
      if (cfgRes.ok) {
        const rows = await cfgRes.json();
        if (Array.isArray(rows) && rows[0] && Array.isArray(rows[0].github_repos)) {
          remoteRepos = rows[0].github_repos;
        }
      }
    } catch (_) {}

    const candidateRepos = Array.from(
      new Set(
        [
          "penguin-app/penguin",
          "penguin-app/penguin-app.github.io",
          hostOwner ? `${hostOwner}/penguin` : null,
          ...remoteRepos,
          "sergiobrey77-ui/penguin"
        ].filter(Boolean)
      )
    );

    try {
      for (const repo of candidateRepos) {
        let res;
        try {
          res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, {
            headers: { Accept: "application/vnd.github+json" }
          });
        } catch (_) {
          continue;
        }

        if (!res || !res.ok) continue;
        const releases = await res.json();
        if (!Array.isArray(releases)) continue;

        for (const rel of releases) {
          if (!rel || rel.draft) continue;
          const assets = Array.isArray(rel.assets) ? rel.assets : [];
          const apkAsset = assets.find(
            (a) =>
              a &&
              typeof a.name === "string" &&
              a.name.toLowerCase().endsWith(".apk") &&
              typeof a.browser_download_url === "string" &&
              a.browser_download_url.length > 0
          );

          if (apkAsset) {
            applyResolvedRelease(rel, apkAsset);
            releaseCheckComplete = true;
            return;
          }
        }
      }
    } finally {
      releaseCheckComplete = true;
    }
  }

  resolveLatestApkRelease();
})();
