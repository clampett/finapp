package com.finapp.javabackend.config;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.client.RestTemplateCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class InternalServiceConfiguration {
    @Bean RestTemplateCustomizer internalServiceToken(@Value("${finapp.internal.token:${FINAPP_INTERNAL_API_TOKEN:}}") String token, @Value("${python.service.url:http://localhost:5000}") String serviceUrl) {
        var service = java.net.URI.create(serviceUrl);
        // Added the shared token only to backend-to-service requests built by Spring.
        return client -> {
            // Matched Uvicorn's HTTP/1.1 service boundary instead of sending an unsupported cleartext HTTP/2 upgrade.
            var transport = java.net.http.HttpClient.newBuilder()
                .version(java.net.http.HttpClient.Version.HTTP_1_1)
                .connectTimeout(java.time.Duration.ofSeconds(3))
                .build();
            var factory = new org.springframework.http.client.JdkClientHttpRequestFactory(transport);
            factory.setReadTimeout(java.time.Duration.ofSeconds(12));
            client.setRequestFactory(factory);
            client.getInterceptors().add((request, body, execution) -> {
            if (!token.isBlank() && service.getScheme().equals(request.getURI().getScheme()) && service.getRawAuthority().equals(request.getURI().getRawAuthority())) request.getHeaders().set("X-FinApp-Internal", token);
            return execution.execute(request, body);
            });
        };
    }
}
