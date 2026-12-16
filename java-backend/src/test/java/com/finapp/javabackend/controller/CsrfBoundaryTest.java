package com.finapp.javabackend.controller;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.finapp.javabackend.config.SecurityConfig;
import com.finapp.javabackend.model.entity.User;
import com.finapp.javabackend.model.entity.UserSession;
import com.finapp.javabackend.repository.UserSessionRepository;
import jakarta.servlet.http.Cookie;
import java.time.LocalDateTime;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.*;

@WebMvcTest(CsrfBoundaryTest.Probe.class)
@Import({SecurityConfig.class, CsrfBoundaryTest.Probe.class})
class CsrfBoundaryTest {
    static final String TOKEN="12345678-1234-1234-1234-123456789abc";
    @RestController static class Probe {
        @PostMapping("/api/v1/accounts") String write(@RequestBody java.util.Map<String,Object> data) {return "ok";}
        @GetMapping("/api/v1/auth/csrf-probe") String read() {return "ok";}
        @GetMapping("/error-probe") String error() {return "error body";}
    }
    @Autowired MockMvc mvc;
    @MockitoBean UserSessionRepository sessions;
    @BeforeEach void session() {
        var user=new User();user.setId(10L);user.setUsername("audit");
        var session=new UserSession();session.setUser(user);session.setExpiresAt(LocalDateTime.now().plusHours(1));
        when(sessions.findByToken(TOKEN)).thenReturn(Optional.of(session));
    }
    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder write() {
        return post("/api/v1/accounts").cookie(new Cookie("finapp_session",TOKEN)).header("X-FinApp-Session",TOKEN).contentType("application/json").content("{}");
    }
    @Test void privateMutationRequiredCsrfCookieAndMatchingHeader() throws Exception {
        mvc.perform(write()).andExpect(status().isForbidden());
        mvc.perform(write().cookie(new Cookie("XSRF-TOKEN","audit-csrf")).header("X-XSRF-TOKEN","wrong")).andExpect(status().isForbidden());
        mvc.perform(write().cookie(new Cookie("XSRF-TOKEN","audit-csrf")).header("X-XSRF-TOKEN","audit-csrf")).andExpect(status().isOk());
    }
    @Test void issuedStrictBrowserReadableCsrfCookieWithoutExposingTheSession() throws Exception {
        mvc.perform(get("/api/v1/auth/csrf-probe").with(r -> { ((org.springframework.mock.web.MockServletContext)r.getServletContext()).setMajorVersion(6); return r; })).andExpect(status().isOk()).andExpect(header().string("Set-Cookie",org.hamcrest.Matchers.allOf(org.hamcrest.Matchers.containsString("XSRF-TOKEN="),org.hamcrest.Matchers.containsString("SameSite=Strict"))));
    }
    @Test void crossSiteMutationWasRejectedEvenWithValidSessionAndCsrfPair() throws Exception {
        mvc.perform(write().cookie(new Cookie("XSRF-TOKEN","audit-csrf")).header("X-XSRF-TOKEN","audit-csrf").header("Sec-Fetch-Site","cross-site")).andExpect(status().isForbidden());
    }
    @Test void errorDispatcherRetainedOriginalResponseWithoutMakingErrorUrlsPublic() throws Exception {
        mvc.perform(get("/error-probe")).andExpect(status().isUnauthorized());
        mvc.perform(get("/error-probe").with(r -> { r.setDispatcherType(jakarta.servlet.DispatcherType.ERROR); return r; })).andExpect(status().isOk());
    }
}
