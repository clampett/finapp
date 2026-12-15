package com.finapp.javabackend.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import org.springframework.web.filter.OncePerRequestFilter;

/** Applied request limits at the Java boundary, including calls bypassing Express. */
public final class ApiRequestSecurityFilter extends OncePerRequestFilter {
    private final Set<String> origins;
    private final Map<String, Window> windows = new HashMap<>();
    private final ObjectMapper mapper = new ObjectMapper();
    private record Window(long start, int count) {}
    public ApiRequestSecurityFilter(String origins) {
        this.origins = new HashSet<>(Arrays.asList(origins.split(",")));
    }
    private synchronized boolean allow(String key, int limit) {
        long now = Instant.now().getEpochSecond();
        windows.entrySet().removeIf(e -> now - e.getValue().start() >= 300);
        Window previous = windows.get(key);
        if (previous == null && windows.size() >= 10000) return false;
        Window next = previous == null ? new Window(now, 1) : new Window(previous.start(), previous.count() + 1);
        windows.put(key, next);
        return next.count() <= limit;
    }
    private void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        if (!request.getRequestURI().startsWith("/api/")) { chain.doFilter(request, response); return; }
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Referrer-Policy", "no-referrer");
        boolean writes = Set.of("POST", "PUT", "PATCH", "DELETE").contains(request.getMethod());
        if (!writes) { chain.doFilter(request, response); return; }
        String origin = request.getHeader("Origin");
        if ("cross-site".equals(request.getHeader("Sec-Fetch-Site")) || (origin != null && !origins.contains(origin))) {
            reject(response, 403, "This request origin is not allowed."); return;
        }
        int limit = request.getRequestURI().startsWith("/api/v1/auth/") ? 65536 : request.getRequestURI().equals("/api/v1/users/me") ? 6 * 1024 * 1024 : 3 * 1024 * 1024;
        if (request.getContentLengthLong() > limit) { reject(response, 413, "Request body is too large."); return; }
        // Counted actual bytes even when Content-Length was absent or misleading.
        byte[] body = request.getInputStream().readNBytes(limit + 1);
        if (body.length > limit) { reject(response, 413, "Request body is too large."); return; }
        if (body.length > 0 && (request.getContentType() == null || !request.getContentType().toLowerCase(Locale.ROOT).startsWith("application/json"))) {
            reject(response, 415, "Use application/json for API requests."); return;
        }
        if (request.getRequestURI().startsWith("/api/v1/auth/") && !request.getRequestURI().endsWith("/logout")) {
            String identity = "";
            try {
                var json = mapper.readTree(body);
                if (json != null) identity = json.path("username").asText(json.path("email").asText(json.path("userId").asText(""))).trim().toLowerCase(Locale.ROOT);
                identity = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(identity.getBytes(StandardCharsets.UTF_8)));
            } catch (Exception ignored) { /* Rejected malformed JSON downstream without logging credentials. */ }
            // Limited each credential identity and the aggregate socket peer; did not trust forged forwarding headers.
            if (!allow("peer:" + request.getRemoteAddr(), 300) || !allow("identity:" + request.getRequestURI() + ":" + identity, 20)) {
                response.setHeader("Retry-After", "300"); reject(response, 429, "Too many authentication requests. Try again later."); return;
            }
        }
        chain.doFilter(new HttpServletRequestWrapper(request) {
            @Override public ServletInputStream getInputStream() {
                ByteArrayInputStream input = new ByteArrayInputStream(body);
                return new ServletInputStream() {
                    @Override public int read() { return input.read(); }
                    @Override public boolean isFinished() { return input.available() == 0; }
                    @Override public boolean isReady() { return true; }
                    @Override public void setReadListener(ReadListener listener) { throw new UnsupportedOperationException(); }
                };
            }
            @Override public BufferedReader getReader() { return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8)); }
        }, response);
    }
}
