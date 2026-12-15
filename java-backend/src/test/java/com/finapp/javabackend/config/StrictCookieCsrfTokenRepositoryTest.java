package com.finapp.javabackend.config;

import static org.junit.jupiter.api.Assertions.*;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class StrictCookieCsrfTokenRepositoryTest {
    @Test void rotationIgnoredIncomingOldCookieAfterClearingToken() {
        var repository = new StrictCookieCsrfTokenRepository(true);
        var request = new MockHttpServletRequest();
        request.setCookies(new Cookie("XSRF-TOKEN", "old-browser-token"));
        var response = new MockHttpServletResponse();
        assertEquals("old-browser-token", repository.loadToken(request).getToken());
        repository.saveToken(null, request, response);
        assertNull(repository.loadToken(request));
        var fresh = repository.generateToken(request);
        repository.saveToken(fresh, request, response);
        assertEquals(fresh.getToken(), repository.loadToken(request).getToken());
        assertNotEquals("old-browser-token", fresh.getToken());
        assertTrue(response.getHeaders("Set-Cookie").stream().allMatch(cookie -> cookie.contains("SameSite=Strict") && cookie.contains("Secure")));
        assertTrue(response.getHeaders("Set-Cookie").stream().anyMatch(cookie -> cookie.contains("Max-Age=0")));
    }
}
