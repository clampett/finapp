package com.finapp.javabackend.config;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class ApiRequestSecurityFilterTest {
    private MockHttpServletRequest request() {
        var r = new MockHttpServletRequest("POST", "/api/v1/auth/login"); r.setRemoteAddr("127.0.0.1"); r.setContentType("application/json"); r.setContent("{\"username\":\"audit\",\"password\":\"wrongpass\"}".getBytes()); return r;
    }
    @Test void rejectedCrossSiteAndUntrustedOriginsBeforeReadingCredentials() throws Exception {
        for (String site : new String[]{"cross-site", "evil-origin"}) {
            var r = request();
            if (site.equals("cross-site")) r.addHeader("Sec-Fetch-Site", site); else r.addHeader("Origin", "https://evil.example");
            var response = new MockHttpServletResponse(); var chain=mock(FilterChain.class);
            new ApiRequestSecurityFilter("http://localhost:8080").doFilter(r,response,chain);
            assertEquals(403,response.getStatus()); verifyNoInteractions(chain);
        }
    }
    @Test void throttledTheSameIdentityDespiteForgedForwardingHeaders() throws Exception {
        var filter = new ApiRequestSecurityFilter("http://localhost:8080");
        for (int i=0;i<21;i++) {
            var r=request();r.addHeader("X-Forwarded-For","10.0.0."+i);var response=new MockHttpServletResponse();
            filter.doFilter(r,response,(req,res)->{});
            assertEquals(i<20?200:429,response.getStatus());
            assertEquals("no-store",response.getHeader("Cache-Control"));
        }
    }
    @Test void rejectedOversizedAndWrongContentTypeBodies() throws Exception {
        for (int size : new int[]{65537,10}) {
            var r=request();r.setContent(new byte[size]); if(size==10)r.setContentType("text/plain");
            var response=new MockHttpServletResponse();var chain=mock(FilterChain.class);
            new ApiRequestSecurityFilter("http://localhost:8080").doFilter(r,response,chain);
            assertEquals(size>65536?413:415,response.getStatus());verifyNoInteractions(chain);
        }
    }
    @Test void forwardedBoundedBodyWithoutConsumingItForTheController() throws Exception {
        var r=request();r.addHeader("Origin","http://localhost:8080");var response=new MockHttpServletResponse();
        new ApiRequestSecurityFilter("http://localhost:8080").doFilter(r,response,(req,res)->assertTrue(new String(req.getInputStream().readAllBytes()).contains("wrongpass")));
        assertEquals(200,response.getStatus());
    }
}
